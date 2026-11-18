"""Atlas voice server. Turns text into speech with Kokoro, on this PC only.

Run by the Atlas control center automatically once setup-voice.bat has been run.
It listens on 127.0.0.1 only, so nothing outside this PC can reach it.

  POST /tts     {"text": "...", "voice": "am_michael", "speed": 1.0}  ->  audio/wav
  POST /stt     16 kHz mono 16-bit WAV bytes  ->  {"text": "what was said"}   (hearing, faster-whisper)
  GET  /health  ->  {"ok": true, "ready": true, "voice": "...", "device": "cuda", "hearing": {...}}

Run with --warm to download the model and make one test sentence (setup-voice.bat does this).
Set ATLAS_VOICE_FAKE=1 to answer with a plain tone instead of speech (used for automated tests).
"""
import io
import json
import math
import os
import re
import struct
import sys
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
PORT = int(os.environ.get("ATLAS_VOICE_PORT", "5005"))
DEFAULT_VOICE = os.environ.get("ATLAS_VOICE", "am_michael")
FAKE = os.environ.get("ATLAS_VOICE_FAKE") == "1"
RATE = 24000
VOICE_RE = re.compile(r"^[a-z]{2}_[a-z]{2,20}$")

lock = threading.Lock()
pipes = {}
state = {"ready": False, "device": "cpu", "error": None}
hear = {"ready": False, "device": None, "error": None}
STT_MODEL = os.environ.get("ATLAS_STT_MODEL", "small.en")
stt_lock = threading.Lock()
stt_model = None


def lang_for(voice):
    # Kokoro voice names start with accent and gender: af_ / am_ American, bf_ / bm_ British.
    return "b" if voice[:1] == "b" else "a"


def get_pipe(lang):
    if lang not in pipes:
        from kokoro import KPipeline
        pipes[lang] = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    return pipes[lang]


def to_wav(samples):
    buf = io.BytesIO()
    w = wave.open(buf, "wb")
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(RATE)
    w.writeframes(samples)
    w.close()
    return buf.getvalue()


def fake_audio(text):
    secs = min(3.0, 0.4 + len(text) * 0.02)
    n = int(RATE * secs)
    data = b"".join(struct.pack("<h", int(6000 * math.sin(2 * math.pi * 330 * i / RATE))) for i in range(n))
    return to_wav(data)


STYLES = ("whisper", "soft", "shout")
STYLE_SPEED = {"whisper": 0.95, "soft": 0.93, "shout": 1.08}


def rms_gain(x, target):
    import numpy as np
    r = float(np.sqrt(np.mean(np.square(x)))) if len(x) else 0.0
    return x * (target / r) if r > 1e-6 else x


def whisperize(x):
    """Whisper has no pitch. Keep the shape of the sound but randomise the phase, which removes the voice's tone."""
    import numpy as np
    n, hop = 512, 128
    win = np.hanning(n).astype("float32")
    pad = np.concatenate([np.zeros(n, "float32"), x, np.zeros(n, "float32")])
    out = np.zeros(len(pad), "float32")
    norm = np.zeros(len(pad), "float32")
    freqs = np.fft.rfftfreq(n, 1.0 / RATE)
    tilt = (1.0 + freqs / 3000.0) ** 0.6  # whispers are breathier and brighter
    rng = np.random.default_rng(7)
    for i in range(0, len(pad) - n, hop):
        spec = np.fft.rfft(pad[i:i + n] * win)
        mag = np.abs(spec) * tilt
        ph = rng.uniform(0, 2 * np.pi, len(spec))
        seg = np.fft.irfft(mag * np.exp(1j * ph), n).astype("float32") * win
        out[i:i + n] += seg
        norm[i:i + n] += win * win
    out = out / np.maximum(norm, 1e-3)
    return out[n:n + len(x)]


def stylize(x, style):
    """x: float32 samples in -1..1. Returns the same voice, delivered as whispered, soft or shouted."""
    import numpy as np
    if style not in STYLES or len(x) == 0:
        return x
    if style == "whisper":
        y = rms_gain(whisperize(x), 0.05)
    elif style == "soft":
        y = np.copy(x)
        for i in range(1, len(y)):  # gentle low-pass: rounder, warmer
            y[i] = 0.55 * y[i] + 0.45 * y[i - 1]
        y = rms_gain(y, 0.045)
    else:  # shout: brighter, pushed hard into a limiter so it sounds strained and loud
        y = np.copy(x)
        y[1:] = y[1:] - 0.55 * x[:-1]  # lift the highs
        y = rms_gain(y, 0.2)
        y = np.tanh(y * 1.5) / np.tanh(1.5)
        y = y * (0.97 / max(1e-6, float(np.max(np.abs(y)))))
    return np.clip(y, -1.0, 1.0).astype("float32")


def synth(text, voice, speed, style=None):
    if FAKE:
        if style in STYLES:
            import numpy as np
            n = int(RATE * min(3.0, 0.4 + len(text) * 0.02))
            t = np.arange(n) / RATE
            x = (0.25 * np.sin(2 * np.pi * 130 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 3 * t))).astype("float32")
            return to_wav((stylize(x, style) * 32767).astype("<i2").tobytes())
        return fake_audio(text)
    import numpy as np
    speed = max(0.6, min(1.6, speed * STYLE_SPEED.get(style, 1.0)))
    with lock:
        pipe = get_pipe(lang_for(voice))
        parts = []
        for _gs, _ps, audio in pipe(text, voice=voice, speed=speed, split_pattern=r"\n+"):
            if audio is None:
                continue
            if hasattr(audio, "detach"):
                audio = audio.detach().cpu().numpy()
            parts.append(np.asarray(audio, dtype="float32"))
    if not parts:
        raise ValueError("The voice produced no audio for that text.")
    pcm = (np.clip(stylize(np.concatenate(parts), style), -1.0, 1.0) * 32767).astype("<i2")
    return to_wav(pcm.tobytes())


def detect_device():
    if FAKE:
        return "fake"
    try:
        import torch
        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:
        return "cpu"



# ---------- hearing: speech to text ----------
HALLUCINATIONS = {"you", "thank you.", "thanks for watching.", "thank you for watching.", "bye.", "thank you", "."}


def add_cuda_dirs():
    """On Windows, let the speech engine find the CUDA libraries that ship inside PyTorch."""
    if os.name != "nt":
        return
    try:
        import torch
        lib = os.path.join(os.path.dirname(torch.__file__), "lib")
        if os.path.isdir(lib):
            os.add_dll_directory(lib)
            os.environ["PATH"] = lib + os.pathsep + os.environ.get("PATH", "")
    except Exception:
        pass


def load_stt(device):
    from faster_whisper import WhisperModel
    compute = "float16" if device == "cuda" else "int8"
    return WhisperModel(STT_MODEL, device=device, compute_type=compute)


def wav_to_float(data):
    import numpy as np
    w = wave.open(io.BytesIO(data), "rb")
    if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
        raise ValueError("Audio must be 16 kHz mono 16-bit WAV.")
    raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype="<i2").astype("float32") / 32768.0


def run_stt(audio):
    kw = dict(language="en", beam_size=1, vad_filter=False, condition_on_previous_text=False, temperature=0.0)
    # Nudge the engine toward the name "Atlas" (it otherwise likes "Alice").
    try:
        segments, _info = stt_model.transcribe(audio, hotwords="Atlas", initial_prompt="Hey Atlas.", **kw)
    except TypeError:  # older faster-whisper without hotwords
        segments, _info = stt_model.transcribe(audio, initial_prompt="Hey Atlas.", **kw)
    parts, bad = [], 0
    for seg in segments:
        if seg.no_speech_prob > 0.6 and seg.avg_logprob < -0.8:
            bad += 1
            continue
        parts.append(seg.text.strip())
    out = " ".join(p for p in parts if p).strip()
    return out


def warm_stt():
    """Load the hearing model. Tries the graphics card first, then falls back to the processor."""
    global stt_model
    if FAKE:
        hear.update(ready=True, device="fake")
        return
    import numpy as np
    add_cuda_dirs()
    silence = np.zeros(16000, dtype="float32")
    for device in (["cuda", "cpu"] if state["device"] == "cuda" else ["cpu"]):
        try:
            with stt_lock:
                stt_model = load_stt(device)
                run_stt(silence)  # a real run: CUDA library problems only show up here
            hear.update(ready=True, device=device, error=None)
            return
        except Exception as e:
            hear.update(ready=False, device=None, error=str(e))
            stt_model = None
            print("Hearing on %s failed: %s" % (device, e), file=sys.stderr, flush=True)


def transcribe(data):
    if FAKE and os.environ.get("ATLAS_FAKE_STT_FILE"):  # automated tests: play back scripted lines
        fp = os.environ["ATLAS_FAKE_STT_FILE"]
        try:
            lines = json.load(open(fp))
        except Exception:
            lines = []
        if not lines:
            return ""
        first = lines.pop(0)
        json.dump(lines, open(fp, "w"))
        return first
    if FAKE:
        n = max(0, len(data) - 44)
        return "ok goodbye" if n > 40000 else ("hello atlas" if n > 4000 else "")
    if not hear["ready"] or stt_model is None:
        raise RuntimeError("Hearing isn't ready" + (": " + hear["error"] if hear["error"] else " yet."))
    audio = wav_to_float(data)
    if len(audio) < 4800:  # under 0.3 seconds
        return ""
    with stt_lock:
        text = run_stt(audio)
    if text.lower() in HALLUCINATIONS and len(audio) < 16000 * 2:
        return ""
    return text


def warm():
    try:
        state["device"] = detect_device()
        synth("Atlas voice ready.", DEFAULT_VOICE, 1.0)
        state["ready"] = True
    except Exception as e:  # keep serving so the control center can show the reason
        state["error"] = str(e)
        print("Voice warm-up failed:", e, file=sys.stderr, flush=True)
    try:
        warm_stt()
    except Exception as e:
        hear.update(ready=False, device=None, error=str(e))
        print("Hearing warm-up failed:", e, file=sys.stderr, flush=True)


class Handler(BaseHTTPRequestHandler):
    server_version = "AtlasVoice"

    def log_message(self, fmt, *args):
        pass

    def _json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._json(200, {"ok": True, "ready": state["ready"], "voice": DEFAULT_VOICE,
                                    "device": state["device"], "error": state["error"], "hearing": dict(hear)})
        self._json(404, {"error": "Not found"})

    def do_POST(self):
        if self.path == "/stt":
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if n <= 44 or n > 4000000:
                    return self._json(400, {"error": "Bad audio size"})
                text = transcribe(self.rfile.read(n))
                return self._json(200, {"text": text})
            except Exception as e:
                return self._json(500, {"error": str(e)})
        if self.path != "/tts":
            return self._json(404, {"error": "Not found"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if n <= 0 or n > 20000:
                return self._json(400, {"error": "Bad request size"})
            req = json.loads(self.rfile.read(n).decode("utf-8"))
            text = str(req.get("text", "")).strip()
            voice = str(req.get("voice") or DEFAULT_VOICE)
            speed = float(req.get("speed") or 1.0)
            if not text or len(text) > 800:
                return self._json(400, {"error": "Text must be 1 to 800 characters."})
            if not VOICE_RE.match(voice):
                return self._json(400, {"error": "Unknown voice name."})
            speed = max(0.6, min(1.6, speed))
            t0 = time.time()
            style = str(req.get("style") or "").lower()
            wav = synth(text, voice, speed, style if style in STYLES else None)
            ms = int((time.time() - t0) * 1000)
        except Exception as e:
            return self._json(500, {"error": str(e)})
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(wav)))
        self.send_header("X-Gen-Ms", str(ms))
        self.end_headers()
        self.wfile.write(wav)


def main():
    if "--warm" in sys.argv:
        t0 = time.time()
        warm()
        if state["ready"]:
            print("Voice test OK on %s in %.1f seconds." % (state["device"], time.time() - t0))
        else:
            print("Voice test failed: %s" % state["error"])
            return 1
        if hear["ready"]:
            print("Hearing test OK on %s." % hear["device"])
        else:
            print("Hearing is not working yet: %s" % hear["error"])
            return 2
        return 0
    threading.Thread(target=warm, daemon=True).start()
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    print("Atlas voice server on %s:%d (voice %s)" % (HOST, PORT, DEFAULT_VOICE), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
