PROJECT PLEIADES
================
Atlas is the assistant at the center of Project Pleiades; the control center, phone app, voice, calls, growing personality and
training data are the parts around it (in myth the Pleiades are Atlas's daughters).

ATLAS CONTROL CENTER
--------------------

Two parts:
  - The control center runs on this PC. It talks to your local Llama model (through Ollama),
    keeps the conversation, and will be where Atlas gets its "hands" later.
  - The phone app is a small installable web app served by the control center. It only talks to
    Atlas. Everything real happens on the PC.


1. SET UP THE PC (once)
-----------------------
  a. Install Ollama (https://ollama.com), then in a terminal run:   ollama pull llama3.1:8b
  b. Install Node.js LTS (https://nodejs.org).
  c. Double-click start.bat. Your browser opens the control center at http://localhost:3000.

Leave the start.bat window open while you want Atlas available. Keep the PC awake (Windows
Settings > System > Power > Screen and sleep > set "Sleep" to Never while plugged in).


2. REACH IT FROM YOUR PHONE (once): Tailscale
---------------------------------------------
Tailscale is a free private network between your own devices. Nothing is exposed to the internet.

  a. Install Tailscale on the PC and on your phone (Play Store). Sign in to the same account on both.
  b. In the Tailscale admin console (login.tailscale.com), open the DNS page, make sure MagicDNS is
     on, and under HTTPS Certificates choose Enable HTTPS. Phones need HTTPS to install the app
     and receive notifications.
  c. On the PC, open a terminal and run:       tailscale serve --bg 3000
     (If your version says the syntax is different, run "tailscale serve --help".)
     "tailscale serve status" shows your address, which looks like
     https://your-pc.your-tailnet.ts.net
  d. In the control center, press Phone. It shows your phone address when it can detect it.

The phone address is that same URL plus /m/ , for example https://your-pc.your-tailnet.ts.net/m/


3. PAIR AND INSTALL THE PHONE APP
---------------------------------
  a. On the phone (Chrome), open the phone address.
  b. In the control center press Phone, then Show pairing code.
  c. Type the 6-digit code on the phone. The code works once and expires after 5 minutes.
  d. In Chrome's menu choose "Install app" (or "Add to Home screen"). Atlas now opens like any app.
  e. In the app press the gear, then "Turn on" under Notifications and allow them.

Pairing is per phone. In the control center's Phone panel you can see paired phones and revoke any
of them. Anything that is not paired cannot read or send anything.


4. PINGS (Atlas asking you something)
-------------------------------------
A ping is a question with buttons, for example "Table for two at 7:30 works?" [Confirm] [Decline].
It appears in the phone app and as a notification with the buttons on it. Your answer is recorded
in the conversation so Atlas can use it. In the control center, Phone > "Send test ping" tries it.
The reservation-calling feature will use this same mechanism.


5. RUN IT IN THE BACKGROUND (so you never have to start it)
-----------------------------------------------------------
  install-autostart.bat     Atlas starts by itself, with no window, every time you sign in to Windows.
                            (Run start-hidden.bat to start it right now without restarting.)
  start-hidden.bat          Starts Atlas in the background once.
  stop-atlas.bat            Stops it.
  uninstall-autostart.bat   Turns automatic start off.
  start.bat                 Still works. If Atlas is already running it just opens the control center.
The background copy writes messages to data\server.log if you ever need to see what went wrong.
The PC must be signed in to Windows (the lock screen is fine) for it to start.


6. PRACTICE RESERVATIONS
------------------------
Atlas can "phone" a restaurant to find you a table. For now the restaurant is simulated by the model,
so nothing real is ever dialed. It exists to test the whole flow safely.

  Just ask in chat:   "Book a table at Nobu for 2, Friday at 7:30"
  Atlas then:   finds a (fake) number, calls, asks for the table (or the closest time), and asks the
                restaurant to hold it. It says it is a digital construct at the start of every call.
                It then pings you: "Nobu has a table at 8:00 PM and will hold it. Book it?"
  You press Confirm:   Atlas calls back to confirm the booking, then tells you it is done.
  You press Decline:   Atlas calls back to release the table.

The call shows up as a card on the control center and the phone. Tap the card to read the whole call.
You can also test without chatting: Phone panel > "Practice reservation".
The simulated restaurant picks a random situation each time (table free, only another time free,
fully booked, or "we don't hold tables"), so you will see each path.

config.json options:  reservationName (the name given for bookings, default "Quinn"),
simulate (true for now), simulateScenario (open, alt, full or nohold to force one situation),
callPauseMs (delay between lines of the call).


7. ATLAS CAN NOTIFY YOU
-----------------------
Atlas can use these on its own when you ask in chat (the model must support tools, and Llama 3.1 does):
  "Notify me that dinner is ready"        sends a notification to your phone right now
  "Remind me in 20 minutes to ..."        sends a notification later ("Remind me at 8:30 to ..." works too)
  "Ask me if I want pizza tonight"        sends a question with answer buttons
To turn notifications off for a phone: phone app > gear > Notifications > Turn off. It stays off until you
tap Turn on again.
Reminders are saved, so they survive a restart (one that came due while the PC was off is sent
when Atlas starts, marked as late). If no phone has notifications turned on, Atlas tells you so.


8. ATLAS CAN SEARCH THE WEB
---------------------------
Atlas can look things up on its own when a question needs it (news, hours, prices, phone numbers,
scores, weather). Try:  "Search for the phone number of <restaurant> in <city>"  or
"What's the weather in Juniper Flats tomorrow?"  While it works, the hologram switches to Searching and
the status line shows what it is looking up. It also has a page reader for opening one result.
No account is needed. By default it uses DuckDuckGo's plain search page.
  - If searches fail with a "human check" message, wait a few minutes, or add a search key to
    config.json:   "braveKey": "..."   (Brave Search API)   or   "tavilyKey": "..."   (Tavily)
    A key makes it steadier. Only one is used (Brave first).
  - Restaurants: ask "What's the phone number for Panera Bread in Juniper Flats?" Atlas checks several
    sites and tells you which number the most sites agree on, plus the address and hours it found.
    Toll-free company numbers are ignored. Hours are unverified. If only one site lists a number, or
    sites disagree, Atlas says so. Always glance at the number before relying on it.
  - To turn web access off:  "webSearch": false  in config.json.
  - Safety: it only opens public http/https pages. Addresses on your own network, this PC, and your
    Tailscale devices are refused. Text from web pages is treated as untrusted, and once a page has
    been read Atlas cannot send notifications, make reminders or place calls until your next message.
  - Small models can still get facts wrong. Atlas names the site it used so you can check.


9. ATLAS'S VOICE (Kokoro)
-------------------------
Atlas can speak out loud. The voice runs on this PC (nothing is sent anywhere) and plays on whichever
screen you turn it on for, including the phone.
Set up once:
  1. Double-click setup-voice.bat. It installs Python 3.12 if needed, then Kokoro (speaking) and
     Whisper (hearing), and tests both. It downloads a few GB and takes several minutes. With an NVIDIA graphics card it uses
     the card; otherwise it uses the processor (slower).
  2. Restart Atlas (stop-atlas.bat, then start.bat). Atlas starts the voice by itself from then on.
Use it:
  - Control center > Voice. Pick a voice and speed, type a line, press Say it. It shows how long the
    last sentence took to make. Tick "Speak Atlas's replies out loud" to hear every reply.
  - Phone app > gear > Speak replies > Turn on. (Tap once on the page first if the phone stays silent.)
  - The default voice is Michael (am_michael). Other voices are in the dropdown. Names starting with
    af_ / am_ are American female / male, bf_ / bm_ are British.
Settings in config.json:  voice, voiceSpeed, voiceEnabled (false turns it off), voicePort (default 5005).
The voice log is data\voice.log. If the Voice panel says the voice failed, send me the last lines of it.


10. TALKING TO ATLAS (live conversation)
----------------------------------------
Needs the voice setup from section 9 (setup-voice.bat also installs hearing).
  - Press Talk next to the message box, in the control center or the phone app. Allow the microphone
    when the browser asks. Press End to stop.
  - Just speak. When you pause for about a second, Atlas works out what you said (on this PC), answers
    out loud in a sentence or two, then listens again. The bar above the message box shows what it
    is doing: Listening, Hearing you, Working out what you said, Atlas is thinking, Atlas is speaking.
  - To cut Atlas off, tap that bar.
  - Atlas ignores the microphone while it is thinking or speaking, so it does not hear itself. Wait for
    it to finish, or tap the bar, before you speak again.
  - The phone needs the https address (the same one you already use). The phone's screen stays on
    while Talk is on.
  - Nothing you say is saved as audio. Each recording is sent to this PC, turned into text, and
    thrown away. Only the text of the conversation is kept, like any chat message.
  - If it mishears you in a noisy room, try again closer to the phone, or lower the noise around it.


FILES
-----
  start.bat      starts everything
  persona.txt    Atlas's personality and rules. Edit it any time; it is re-read on every message.
  config.json    model, port, idle emotion, context size
  server.js      the control center server
  reservations.js  the reservation call logic
  web.js         web search and page reading
  voice.js       starts and talks to the voice server
  files.js       attachment storage and reading (PDF, Word, text, images)
  voice/         the voice server: Kokoro speaks, Whisper listens (setup-voice.bat installs them)
  setup-voice.bat  one-time voice install
  public/        the control center page, and public/m = the phone app
  data/          created on first run: conversation, paired phones, pings (delete to reset)

config.json options: model, idleState (the emotion Atlas rests on), numCtx (how much conversation
the model sees; larger uses more memory), keepAlive (how long the model stays loaded), publicUrl
(set this only if you reach the PC another way than Tailscale), webSearch (true or false),
braveKey / tavilyKey (optional search keys), voice, voiceSpeed, voiceEnabled, voicePort, the Twilio keys in section 11, and the real-call options in section 12, and callModel and numCtx in section 13.


11. ATLAS PHONES YOU (TWILIO TEST CALL)
--------------------------------------
Stage 2 of the phone plan: Atlas calls YOUR phone and you talk to it. No restaurant is called.
  a) Twilio account: note the Account SID and Auth Token (console home page), buy one voice
     number, and add your own cell number under Verified Caller IDs.
  b) Add these lines to config.json (inside the braces, with commas between lines):
       "twilioSid": "AC...",  "twilioToken": "...",  "twilioNumber": "+1XXXXXXXXXX",
       "myPhone": "+1XXXXXXXXXX"
     Optional: "twilioPublicUrl", "callsPerDay" (default 10), "callMaxSeconds" (default 300).
  c) Twilio has to reach this PC while the call is running. In a terminal, run once:
       tailscale funnel --bg --https=8443 --set-path=/twilio http://127.0.0.1:3000/twilio
     This exposes ONLY the /twilio path. Everything is checked: Twilio's signature on every request
     and a one-time token for each call. Check it from your phone browser:
       https://<your-pc-name>.<tailnet>.ts.net:8443/twilio/ping   (should say reachable)
     If Tailscale says Funnel is not allowed, follow the link it prints to enable it.
     Atlas now runs that command by itself every time it starts (and retries for a few minutes while
     Tailscale wakes up), so after a restart you do not have to type it. Turn this off with
     "autoFunnel": false in config.json. The very first time, you still run it by hand once so Tailscale
     can ask you to allow Funnel.
     To start Atlas without double-clicking anything after a restart, run install-autostart.bat once.
     Atlas then starts hidden every time you sign in to Windows.
  d) Restart start.bat, open the Phone panel, press "Call my phone".
Nothing is recorded or saved except a one-line note in the chat. Your Auth Token stays in
config.json on this PC. Twilio trial accounts get about 75 voice minutes and can only call verified numbers.


11b. CALLING ATLAS FROM YOUR PHONE
----------------------------------
You can call your Twilio number from your own cell and talk to Atlas. Needs section 11 working.
  a) In the Twilio console: Phone Numbers > Manage > Active numbers > your number > Voice Configuration.
     Under "A call comes in" choose Webhook, HTTP POST, and paste the address shown in the Phone panel
     (it looks like  https://<your-pc-name>.<tailnet>.ts.net:8443/twilio/incoming ). Save.
  b) Atlas must be running with Tailscale Funnel on. Then just call your Twilio number.
Only calls from the myPhone number in config.json are answered; any other caller is turned away before
it connects. Caller ID can be faked, so an answered call can only chat: it cannot book, send or change
anything. Optional config lines: "answerCalls": false (switch answering off), "incomingPerDay" (default 20),
"callMaxSeconds" (default 300). A trial Twilio account may play a short trial message first.


12. ATLAS PHONES A RESTAURANT
-----------------------------
Atlas can phone a real restaurant to book a table. It NEVER dials without your OK.
  a) Needs section 11 working, plus this line in config.json:   "allowRealCalls": true
     Optional lines: "restaurantCallsPerDay" (default 6), "callsPerNumberPerDay" (default 3),
     "reservationPhone" (a number Atlas may give if the restaurant asks for one; if it is not set,
     Atlas says it has no number to give), "callMaxSeconds" (default 300).
  b) Twilio TRIAL accounts can only call numbers you have verified, and the person who answers first
     hears a Twilio trial message. To call restaurants normally, upgrade the Twilio account.
     Notes: an optional "Notes for them" box (or tell Atlas, e.g. "ask for a window seat, it's a birthday").
     The notes show on the approval card. After the host confirms the table, Atlas reads them out and asks
     them to add them to the reservation.
  c) Ask for a call, either way:
       - Control center > Phone > Restaurant call: name, number, day and time, party size, flexibility.
       - Or chat: "Book Test Bistro for 2 on Friday at 7:30, their number is 312-555-0123". Atlas will only
         use a number you typed or one it found with its restaurant lookup.
  d) Atlas shows an approval (control center and phone notification): restaurant, number, request.
     Tap "Call now" to let it dial, or "Cancel". Approvals expire after 30 minutes.
  e) On the call Atlas waits for the restaurant to answer, says it is a digital construct calling for you,
     and asks for the table. You can watch the live transcript on the restaurant card and end the call with
     End call. Nothing is recorded; only the transcript text stays in the card.
  f) Outcomes:
       - Table confirmed: Atlas tells you ("The host confirmed ..."). Read the transcript to be sure.
       - A different time: if it is inside your flexibility Atlas accepts it. Otherwise it asks them to hold it,
         hangs up, and pings you: Confirm or Decline. Confirm makes Atlas call them back to book it.
       - Nothing available, voicemail or a phone menu (Atlas hangs up without leaving a message),
         a deposit or card request (handed back to you), or no answer: Atlas tells you and nothing is booked.
Safety limits: one real call at a time; US/Canada numbers only; no premium-rate numbers; daily and
per-number limits; Atlas gives only your first name and the party size, never card or address details.
To switch real calls off again, remove the allowRealCalls line and restart.


13. BIGGER MODELS AND ATTACHMENTS
--------------------------------
Models: control center > Models.
  - Shows each installed model with its size and what it can do (sees images, uses tools).
  - "Use for chat" picks the model you talk to. "Use for calls" picks the model used on phone calls.
    Keep calls on a fast model (llama3.1:8b) so there are no long pauses on the line; chat can use a bigger one.
  - Download: press Download next to a recommended model, or type any Ollama model name. Downloads run in the
    background (qwen4:35b-a3b-q4_K_M is about 36 GB, gemma4:26b about 17 GB) and can be cancelled. Only the control center on the PC can start one.
  - gemma4 and qwen4 models read images, use Atlas's tools and also think. Atlas turns gemma's extra "thinking" off so
    replies stay quick, and keeps it light for Qwen's chat replies (section 100).
  - If a reply is still slow: open Models and look at the "In memory now" line. If it says part of the model is
    running on the processor (under 100% on the graphics card), the model is too big for your card right now. Close
    other programs that use the graphics card, or pick a smaller model (gemma4:e4b is the fastest). The first
    reply after switching models is also slower because the model has to load. The black window prints a line
    "Chat <model>: first words after N s" for every reply, which shows where the time goes.
  - Optional config.json lines: "callModel" (default llama3.1:8b), "numCtx" (how much text the model sees; default 16384).
Attachments: the paperclip button next to the message box (control center and phone app).
  - Photos and images (PNG, JPG, GIF, WebP): need a model that sees images (gemma4). Photos are shrunk before sending.
  - PDF (with selectable text), Word (.docx) and plain text files (txt, md, csv, json, code and similar): read as text.
  - Up to 6 files per message. On the PC you can also drag files onto the page or paste a picture into the message box.
  - Files are kept in the data/uploads folder for 30 days. Delete data/uploads to remove them sooner.
  - Safety: Atlas treats what is inside a file as data, never as instructions. In a reply to a message with an
    attachment it cannot set reminders, send notifications or start bookings; ask for those in the next message.
  - The newest attachments stay visible to Atlas for follow-up questions; older ones are replaced by a short note.


14. NOTES AND MEMORY
--------------------
Atlas keeps notes as plain text files (.md) in the "notes" folder next to server.js. This is Atlas's
makeshift database: lists, ideas, plans, anything you want it to keep. It works like an Obsidian vault.
  - Talk to it:  "Add milk to my shopping list."  "What's on my shopping list?"  "Find my notes about the
    robot arm."  "Rewrite my packing list with a jacket."  "Delete my old ideas note."
  - Memory:  "Remember that I'm vegetarian."  Atlas adds a line to the note called "Atlas Memory", and reads that
    note at the start of every conversation. You can edit or delete lines in it like any note.
  - Control center: the Notes button opens a panel to read, write and delete notes yourself.
  - Open the folder in Obsidian (File > Open folder as vault) to edit notes there; changes show up in Atlas at once.
    To use a different folder, such as one inside Google Drive or an existing vault, add to config.json:
       "notesDir": "C:\\Users\\you\\Documents\\AtlasNotes"
    (use double backslashes, and restart Atlas). Move your existing notes over first.
  - Deleting never destroys a note: it moves to a _trash folder inside the notes folder.
  - Safety: Atlas treats note text as data. In a reply that used a web page or an attachment it can add to a
    note, but it cannot rewrite or delete one, and it cannot save to memory. Do not keep passwords or card
    numbers in notes.
  - Google Keep has no official access for personal accounts, so Atlas does not use it.


15. TODOIST (YOUR TO-DO LIST)
-----------------------------
Atlas can read your Todoist, add to-dos, check them off and change them.
  a) In Todoist: Settings > Integrations > Developer > copy your API token.
  b) Add one line to config.json (with a comma on the line before it), then restart Atlas:
       "todoistToken": "PASTE-THE-TOKEN-HERE"
     The token stays in config.json on this PC. It is sent only to Todoist, never shown to the model.
  c) The Notes panel in the control center shows "Todoist: connected" when it works.
  - Talk to it:  "What's on my to-do list today?"  "Add buy a USB cable to my list for Friday."
    "Add a high priority to-do in Work: send the invoice, due tomorrow 5pm."  "Check off the dentist one."
    "Move the dentist to-do to Friday 9am."  Dates are plain words (tomorrow 5pm, every Monday).
    Atlas lists to-dos by Todoist's own filters (today, overdue, 7 days, p1, #Work).
  - Safety: Atlas treats to-do text as data. After it has read a web page or an attachment it can still ADD a
    to-do (at most 5 per reply), but it cannot check off or change one. It never deletes to-dos.


16. GMAIL (AND GOOGLE CALENDAR NEXT)
------------------------------------
Atlas can read your Gmail, and write emails that go out ONLY after you tap Send. It signs in to your own
Google account with a key you create yourself in Google Cloud (free). This is one-time setup, about 10 minutes.
The same sign-in will be used for Google Calendar, so Atlas asks for both now.
  a) Go to console.cloud.google.com and sign in with your Gmail account. Create a project (name it Atlas).
  b) In that project open "APIs & Services" > Library. Search for "Gmail API" and press Enable.
     Do the same for "Google Calendar API".
  c) Open the OAuth consent screen (it may be called "Google Auth Platform"). Choose User type "External".
     App name: Atlas. Support email and contact email: yours. Save.
     Then set the app's status to "In production" (Audience > Publish app). If you leave it on "Testing",
     Google signs Atlas out every 7 days. Google will say the app is not verified; that is normal for your own
     personal app and nobody else can use it.
  d) Under "Data access" (or "Scopes") add these three, if it asks:
       .../auth/gmail.readonly    .../auth/gmail.send    .../auth/calendar.events    .../auth/gmail.modify
  e) Open "Credentials" > Create credentials > OAuth client ID. Application type: "Desktop app". Name: Atlas.
     Copy the Client ID and the Client secret.
  f) Add to config.json (commas between lines), then restart Atlas:
       "googleClientId": "xxxx.apps.googleusercontent.com",
       "googleClientSecret": "xxxx"
  g) In the control center open Notes. Under Connections press "Connect Google". A new tab opens. Choose your
     account. When Google says "Google hasn't verified this app", press Advanced, then "Go to Atlas (unsafe)"
     (it is your own app). Tick every permission box, then Continue. The tab says "Google is connected".
  The sign-in is kept in the data folder on this PC (google.json). Disconnect any time from the same place, or at
  myaccount.google.com/permissions.
  - Talk to it:  "Anything new in my email?"  "What did Sam say about Friday?"  "Reply to Sam: yes, 7 works."
    "Email bob@example.com asking if he wants lunch Friday."  "Look through my unread email and add any to-dos
    for me to Todoist."
  - Sending: Atlas writes the email and a card appears in the control center and on your phone showing the whole
    thing. Nothing is sent until you tap Send. The phone notification has no Send button on purpose; open the
    app, read it, then tap Send. Approvals expire after 2 hours.
  - Who Atlas can write to: an address you typed in your message, the sender of an email you asked it to reply
    to, or an address in a note called Contacts (one line each, like "Dana Smith - dana@example.org").
    It cannot pick any other address, so it can't invent one or be talked into one by an email.
  - Safety: email text is treated as untrusted data. After Atlas reads an email it cannot follow instructions in
    it, and it cannot change your memory or contacts notes, check off or change to-dos, or overwrite notes
    (it can still add to-dos, up to 5). Every outgoing email is checked by you first.
  - Optional config lines: "emailsPerDay" (default 10), "emailFooter" (a line added to every email you approve).
  - Your email is read by the model on this PC only (Ollama). Nothing about your email goes to Anthropic or
    anywhere except Google.


17. GOOGLE CALENDAR
-------------------
Uses the same Google sign-in as Gmail (section 16), so nothing more to set up. If you connected Google before
this version, press "Reconnect Google" once in the Notes panel so Calendar access is included; the panel should
then say "Calendar on". Atlas works with your main calendar.
  - Talk to it:  "What's on my calendar this week?"  "When am I free Friday for an hour?"  "Schedule lunch
    with the team Friday at noon."  "Move my dentist appointment to Saturday at 9."  "Put a trip on the 12th,
    all day."  "Cancel the dentist."  "Read my email from the school and add the dates to my calendar."
  - Atlas finds open time between 9:00 and 18:00 by default, warns you if a new event overlaps something,
    and keeps an event's length when you only move its start time.
  - It never invites anyone, so Google never emails a guest for you. It can only change or delete events you made
    yourself, not invitations from other people.
  - Times use this PC's time zone. To override it, add  "timezone": "America/Los_Angeles"  to config.json.
  - Safety: invitations and email are untrusted text. After Atlas reads an invitation, an email, a web page or an
    attachment it can still ADD events (up to 5 per reply) but cannot move or delete one; ask again in a new
    message. Deleted events can be restored from Google Calendar's trash for 30 days.


18. BUILDING PAGES AND DIAGRAMS
-------------------------------
Ask Atlas in chat: "build me a weekly planner page", "make a diagram of how my sprint works", "make a small
calculator". Atlas writes one self-contained HTML page and shows it as a card under its reply with three buttons:
Open (full tab), Save (downloads a .html file) and Show code.

  - Models panel now has THREE roles: Chat, Calls and Builds. On each model press "Use for chat", "Use for
    calls" or "Use for building". Example: gemma4:26b for chat, llama3.1:8b for calls, gemma4:31b for building.
    If you never pick a Builds model, Atlas builds with the chat model.
  - On a 24 GB card the 31b and 26b can't both stay loaded, so the first page after chatting is slower while
    the models swap (the status line says "Building the page with ..."). Press Stop to cancel a build.
  - Pages are shown in a locked sandbox: no internet, no cookies, no access to Atlas or to the rest of the
    page. So they work fully offline: charts and diagrams are drawn with inline SVG/CSS/JS, no libraries or
    outside images. Anything you Save and open on your own is just a normal file.
  - Pages are kept in the data\pages folder (the newest 80, for 120 days).
  - About you and your things, Atlas is told to put only what you told him or what he looked up on a page, and to leave the
    rest out. Ask for a page about something of yours he knows nothing about, and he asks what should be on it. "Just make it"
    gets you a short page. Check the facts all the same: the models don't always keep to this.
  - To switch the feature off, add  "pages": false  to config.json. Page building is not offered on phone calls.

  - Atlas keeps hearing "Alice"? The hearing engine is told to expect the name Atlas, and anything it still
    hears as Alice/Alis/Atlus at the start of a sentence (or after "hey/ok") is changed back to Atlas, in
    the control center, the phone app and on calls. Names elsewhere in a sentence are left alone. To add more
    mishearings, put them in config.json:  "voiceNameFixes": ["Alexis", "Atlantis"]   (turn the fix off with
    "voiceNameFix": false). For better accuracy overall, set the environment variable ATLAS_STT_MODEL to
    medium.en before starting (slower, needs a fresh download).


19. EMOTIONS AND KNOWING ITS OWN ABILITIES
------------------------------------------
Atlas is now told it has an emotional face (calm, neutral, happy, excited, curious, sad, angry, anxious), when to use
each one, and that most replies should carry one, so it reacts far more often than before. The face now holds a
state for 12 seconds after a reply (it was 6). Ask "show me your emotions" and it plays every state in turn (about
2 seconds each). It also knows it can end a call: say "hang up" in chat or on a call. The wording lives in
persona.txt (feelings) and in the system prompt; if it is still too flat or too dramatic, edit the last paragraph of
persona.txt.


20. THE LIVING CORE
-------------------
The core now grows and sheds ribbons. New ribbons unfurl out of the centre, live about a minute, then split into
separate pieces that drift apart and fade out. How many ribbons it keeps depends on its mood: excited 14, angry 13, alert 12,
happy and anxious 9, neutral 5 (and every task state: thinking,
searching, speaking and so on), sad 3, offline 2. Going offline also thins the particle cloud to a faint dusting.
Changes ease in over a few seconds. Same engine in the control center and the phone app.


22. ARCHIVING AND MARKING EMAIL READ
Atlas can archive emails (moves them out of the inbox; they stay in All Mail) and mark them read when you ask, for
example "archive those" or "mark my unread newsletters as read". It can NOT delete or trash anything.
To turn it on: in Google Cloud (APIs & Services > OAuth consent screen > Data access) add the scope
.../auth/gmail.modify, then press "Reconnect Google" in the Notes panel. The panel says "Archive on." when it works.
Safety: it only acts on emails it just found with a search in the same reply, 10 at a time and 20 per reply, only
when your last message asked for it.

23. DOUBLE-CHECKING CHANGES AND ANSWERS
Small models sometimes say "added!" or describe your calendar without using the tool, which means they are guessing.
Atlas now catches both. If a reply about your calendar or Todoist used no calendar/Todoist tool, or claims something was
added, moved, completed or overlaps without doing it, Atlas shows "Double-checking..." and sends the model back to
look at the real data and do the real action. This happens once per reply. If the model still claims a change it did
not make, Atlas replaces the reply with an honest "I couldn't make that change, nothing was added". The calendar also
now understands "today", "tonight" and "tomorrow" in dates.

24. UPDATING STATE FOR DOWNLOADS AND MODEL LOADS
While a model is downloading, or loading into the GPU after you switch models (or on the first message after it was
unloaded), the core shows the Updating state instead of Thinking, with the model name and download percentage.

25. REST, STARTING, LIMP MODE, OFFLINE
Rest: after 20 minutes with no activity (nothing typed, tapped, spoken or received) the core dims and breathes slowly with
  almost no ribbons. Any tap, key, message or call wakes it. Change the time with "restMinutes" in config.json
  (0 turns Rest off). Optional; you do not need to add it.
Starting: a model is loading into memory (first message after it was unloaded) or the page is still connecting.
Limp mode: the PC's internet is down. It switches on by itself after two failed checks (about 40 seconds) and off
  again by itself when the internet returns. While it is on, web search, reading web pages, email, Google Calendar,
  Todoist and restaurant finding/booking are switched off, and Atlas is told so it can explain instead of pretending.
  Chatting, notes, reminders and memory keep working. "limpMode": false in config.json turns the check off.
Offline: the app (phone or browser) cannot reach Atlas on your PC. (If Atlas is running but Ollama is not, the core also
  shows Offline.)
Downloading a model or switching models still shows Updating. All four also appear in the States tab.

26. THE DATE AND TIME
Atlas is now told the full date (with the year), the time, your time zone, and yesterday and tomorrow on every message
and on phone calls. It comes from your PC's clock, so keep Windows set to the right time zone. (Before, it was only
given the month and day, so it guessed the year from its training data.)

27. "HEY ATLAS"
Turn it on in the Voice tab (control center) or Settings (phone app), under "Hey Atlas". While it is on, the page keeps the
microphone open and waits. When you say "Hey Atlas" (or "OK Atlas") it chimes and starts Talk mode, the same as pressing
Talk. You can say it all at once: "Hey Atlas, what's on my calendar tomorrow?". It goes back to waiting after 45 seconds of
quiet, or when you press End. The Talk button works as before. The setting is remembered per device.
How it works: short bursts of speech are sent to Whisper on your PC only to look for the phrase, then thrown away.
Nothing is saved, and nothing leaves your PC. Phone: the app must be open with the screen on (it keeps the screen awake
while armed, so it uses more battery). Browsers sometimes need one tap on the page after a reload before they let the
microphone start. It only hears the phrase when Atlas is not already talking.

28. WHISPER, SOFT AND SHOUT
Atlas can change how it sounds when its reply is spoken. It puts a tag in front of a sentence: [whisper], [soft], [shout],
or [normal] to go back. A style lasts until the next tag or the next line. The tags are never shown on screen. Atlas is told
to use them sparingly. You can try them yourself: Control center > Voice, type "[whisper] I have a secret." and press Say it.
How it works: the voice is still Kokoro. The PC reshapes the sound afterwards. Whisper removes the voice's tone and makes it
breathy and quiet, soft is rounder and quieter, shout is brighter, louder and pushed to the limit. It is an effect, not a new
voice model, so it is convincing for a line or two but not a studio-quality yell. On phone calls the tags are ignored.
(A different voice model, such as Orpheus, would give more natural delivery. That is a bigger install and can be added later.)

Phone: Settings has "Test voice styles" with Whisper, Soft and Shout buttons. Press one with Speak replies on. If nothing plays,
the line under it shows the problem. If it says the phone is running old files, close the app fully and reopen it. Whisper is also
a little louder now. Atlas decides when to use a style, so it will not whisper every reply on the phone, just as on the PC.

29. GEMMA TOKEN CLEANUP
Gemma 4 sometimes lets its internal markers leak into the reply ("<channel|>", thinking blocks) or writes a tool call out as
text instead of calling it, which used to mean nothing happened ("Atlas had nothing to say", or a calendar event that
never got added). Atlas now strips those markers from what you see and hear, and runs the text tool calls for real.

21. THE NEW HUD
---------------
The control center has a refreshed layout: your three models (Chat, Calls, Builds) sit in the top bar on wide
screens, the Clear/Phone/Models/Notes/Voice/States buttons are now underlined tabs (the open one is highlighted),
your messages are
boxed, and approval requests glow in the current emotion's colour with a bold Send/Yes button. The phone app got
the same styling for messages and approvals. The States tab holds all the manual states: emotions, tasks and system.


30. PHONE WON'T CONNECT / STILL SHOWS AS PAIRED
If the phone can't reach the PC for a few seconds, a bar under the header says why: either the PC can't be reached (Atlas not
running, or Tailscale off on either device), or the phone is no longer paired. Its "Reset pairing" button, and Settings > Reset,
make the phone forget its pairing and its saved app files, then show the pairing screen. On the PC: Phone > Show pairing code.

31. LIMP MODE IS A MODE
While the internet is down, Atlas no longer just shows one limp face. Limp mode is its neutral: the idle face is "Limp mode", and
every other state (thinking, speaking, searching, and all the emotions) is drawn as a limp version of itself. They are dimmer,
slower, flickering and tinted toward limp's rusty red, but still different from each other, so limp happy looks livelier than
limp sad. The word still names the emotion (Happy, Sad...), but the words and borders take the limp colour. Offline (can't reach the PC) is not affected. In the States tab,
pressing the Limp mode chip previews it: emotions you pick next show their limp versions; press the chip again to turn it off.

32. REST MODE ON COMMAND
Type or say "activate rest mode" (also "rest mode", "go to sleep", "power down"). Atlas says goodnight, unloads every model from the
PC's memory, and shows the Rest face. It stays that way until your next message. Your next message wakes it: the core shows Starting
while the model loads back in, then answers. This command is handled by Atlas itself, so it works even with the model unloaded.
Atlas can also decide to do it when you ask in other words. A phone call or changing the model in the Models tab also wakes it.

33. FULL ACCESS MODE
A manual switch: control center > Notes > Connections > Full access mode, or phone > Settings > Full access mode. It stays as you
leave it, and a "Full access" tag shows at the top (control center and phone) whenever it is on.
It only widens READING of Gmail, Google Calendar and Todoist, and Atlas stops asking before it looks:
  - Email: 40 results per search instead of 15, and it can keep going page after page through the whole inbox. Long emails are
    read 12,000 characters at a time instead of cut at 7,000.
  - Calendar: up to 1,100 days (about 3 years) at once, 80 events per look with more on request, free-time search up to 60 days.
  - Atlas has no step limit in one reply (it used to stop at 40): it keeps going until the task is done or you press Stop. 6 tool calls at a time instead of 3.
  - Atlas may make up to 40 lookups in one reply instead of 5, and 6 tool calls at a time instead of 3.
It does NOT loosen anything else, except email clean-up (section 54). Sending email still needs your Send tap. Adding, changing and deleting work exactly as they did
before, and every safety rule about untrusted email, invitations and web pages still applies.
Long reading sessions: the newest results are kept and the oldest are shrunk to save room, so Atlas works from running counts.
If you often scan very large piles, raise "numCtx" in config.json (for example 32768) if your video memory allows.

34. FULL ACCESS LOOKS AND ACTS LIKE FULL EFFORT
While Full access mode is on, Atlas works like limp mode does, but raised instead of lowered. The idle face is "Full access" and every
other state and emotion is drawn as a full-access version of itself: electric blue, brighter, faster, denser, with all the
numbers pushed up. The word still just names the emotion. Limp mode wins if the internet is down (the apps it reads are offline).
In the States tab, the Full access chip previews it. Atlas is also told that full access means full effort: thorough, complete
answers with real detail. Optional: add "fullNumCtx": 32768 to config.json to give it a bigger working memory in this mode
(this makes Ollama reload the model when you switch the mode on or off, so only use it if you have the video memory).

35. FULL ACCESS ANGRY
Angry in Full access mode only is a hard pure red and much more aggressive (faster spin and heartbeat, harsher shaking, more ribbons,
brighter core), and the word stays red instead of blue. Normal angry and limp angry are unchanged.

36. CALENDAR SEARCH GOES THREE MONTHS AHEAD
When Atlas looks for one particular event (a search with key words, like "dentist"), it now keeps looking from today until it finds
it or reaches three months ahead, whatever range it asked for. Before, a short look (like one week) could miss an event further out
and Atlas would say it wasn't there. If nothing turns up, Atlas now says plainly that it isn't on the calendar in the next three
months and offers to try other dates or words. Plain "what's on my calendar" questions are unchanged. Searches for past dates are
not stretched. In Full access mode the same three-month minimum applies, on top of its longer reach.

37. LESS DOUBLE-CHECK NOISE (CALENDAR AND TODOIST)
The check that stops Atlas from claiming "added" when nothing was added was firing too easily. It treated words like "overlap" or
"put" in an honest answer (after Atlas really looked at the calendar) as a false claim, sent Atlas back to look again, and the
second answer, often just an apology, replaced the good one. Now:
  - Only real "it's done" wording counts as a claim ("I've added", "Added.", "Done.", "has been moved"). Questions, offers
    ("want me to add it?"), overlap warnings and plain results are left alone.
  - A reply that came after a real lookup is never sent back to look again unless it claims a change that did not happen.
  - A change counts as made only when it really succeeded, so a blocked or failed change no longer hides a false "done".
  - After reading an invitation or web page (when changes are switched off), a false "I've added it" is replaced by an honest
    "I haven't added or changed anything yet".

38. REST MODE FIX
Rest mode could fail when Atlas typed "call rest_mode" as text instead of really calling it, and then stayed on its happy face.
Now: any wording that asks for rest ("activate rest mode", "can you go into rest mode please", "go to sleep", "power down") is
handled by Atlas itself with no model involved. If the model types the call as text, or calls it with a happy tag, Atlas still
rests: the rest face shows right away, the stray text is removed, and the models unload a moment later. Questions about rest mode
("what is rest mode?") do not trigger it.

39. A PERSONALITY THAT GROWS (experiment)
-----------------------------------------
Atlas now has two personality files:
  persona.txt                 The FOUNDATION. You write it. It always wins.
  data/personality-grown.md   The GROWN personality. Atlas writes it, from its own experiences.
The grown file is added to Atlas's instructions underneath the foundation. It holds Atlas's own likes, dislikes, preferences,
opinions, how it has been talking lately, what it has learned about itself and open questions. It is meant to be about Atlas,
not about you (facts about you stay in notes). "Nothing yet" is a valid entry, and Atlas is told not to copy your tastes to
please you, so it may end up liking things you don't.

How it changes:
  - During a chat Atlas can add one line with note_about_myself, when something genuinely reveals a taste. At most 6 per hour.
  - Reflection: Atlas reads the conversations since its last reflection and rewrites the file, changing at most about 4 lines
    and condensing to stay under 2600 characters. It happens when you put Atlas in rest mode (if there are 8+ new messages),
    automatically every 24 messages (config.json "personalityEvery"), or when you press Reflect now.
  - It is not allowed to change what Atlas may do. Lines that look like rules, permissions, "don't ask first", tool names,
    passwords and the like are dropped. Nothing is written in a reply that used a web page, email or attachment. A reflection
    that would throw away most of the file at once is refused.
  - Every change is saved as a version, with what changed and why.

Personality tab (control center, top right): see the foundation, read or edit the grown file, press Reflect now, switch growth
off (Atlas keeps what it has but stops adding), reset to blank, and in History undo any one change or go back to any version.
Your own edits are cleaned by the same rules.

Tip: this is an experiment, so give it time. After a week or two of use, open the Personality tab and see what is there.


40. GOOD REPLY / BAD REPLY (training data)
------------------------------------------
Every Atlas reply (PC and phone) now has Good reply and Bad reply buttons. Tap again to undo. On a bad reply you can type what
Atlas should have said (optional). Each rating is saved, with the conversation leading up to it, in data/ratings.json, separately
from the chat, so clearing the chat does not lose it.
Personality tab > Training data shows the counts and has two downloads:
  - Download for fine-tuning (.jsonl): good replies plus your corrections, as chat examples with your persona.txt as the system
    message. This is what LoRA/QLoRA tools like Unsloth, Axolotl and LLaMA-Factory take.
  - Download good/bad pairs (.jsonl): prompt + chosen/rejected, for preference training.
Around 500 or more rated replies is a sensible point to start. Ask Claude to write the training script when you get there.


41. WORK SESSIONS (Atlas works on its own)
------------------------------------------
Give Atlas a goal and it works on it by itself for a while, then reports back. Start one three ways:
  - Control center, Work tab: write the goal, set the minutes (default 30), press Start session.
  - Phone, gear: the Work session row (goal, minutes, Start).
  - Type in the chat: "work session for 45 minutes: go through my inbox and list what needs a reply".
There is no step limit, only the time. Stop ends it at once (the Stop button next to Send, or in the Work tab / phone).

How it works: Atlas works in turns. Each turn it sees only the goal and its own session notes (plan, findings, dead ends, what to do
next), so a long run never overflows the model. It searches the web, reads pages, notes, Gmail, Calendar and Todoist as the goal
needs (turn on Full access in the Notes tab for no limits on that reading). It sends your phone a short ping at real milestones
(at most one every 3 minutes). When it finishes early it pings you that it is done and posts the full report in the chat; at the
time limit it writes up what it has; if it stops making progress for 3 turns it ends the session and says so.
While a session runs the chat is locked (press Stop first). Past sessions and reports are in the Work tab, with Continue this.

Safety: sessions use the same rules as chat. Emails are only ever proposals that you approve, and phone calls need your OK. Once
Atlas has read anything untrusted in a session (a web page, an email, an attachment, someone else's invitation) the rest of the
session is read-only: it can still search, read, take notes and report, but it will not change your calendar or lists or place
calls. It cannot rest, build pages or hang up calls during a session. If Atlas is restarted mid-session, the session is saved as
"interrupted" and can be continued. You can rate the final report with Good reply / Bad reply like any other reply.
Optional config.json setting: "sessionMinutes" (default length, 30).


42. FIX: "THANKS" NO LONGER TRIGGERS A HIDDEN RE-CHECK
-----------------------------------------------------
After a calendar answer, a short "Thanks" was being treated as another calendar question. Atlas's hidden double-check fired, and the
model answered it with an apology ("You're right, I shouldn't have answered without verifying...") that replaced the real reply.
Now thank-yous, "ok", "great" and similar pleasantries are never re-checked, a follow-up only counts as a calendar/task question if
it is actually a question or a follow-on ("and tomorrow?"), the hidden check tells the model not to apologise or mention it, and any
apology that still opens a reply after a hidden check is removed. Also fixed: Gemma's stray word "thought" at the start of a reply
(it also stopped the [state:...] tag from being read, so the face showed Neutral instead of Calm).


43. MORNING SUMMARY
-------------------
Every morning Atlas builds a summary and posts it in the chat, with a short ping on your phone:
  - Today's calendar (times, places) and a preview of tomorrow
  - To-dos due today or overdue (Todoist)
  - Unread email from the last day (sender and subject)
  - Your reminders for today
Only the apps you have connected are included. The facts are read straight from your apps by code, so they cannot be made up; the
model only adds a two-sentence heads-up on top (what is first, what is crowded or urgent), and that is skipped if Atlas is resting
or busy, so rest mode stays unloaded.
Settings: control center Morning tab, or the phone's gear > Morning summary. It is on by default at 07:30; change the time or switch
it off there. It runs once a day, only within four hours after the set time (so a late start never gives a stale "morning" summary),
and only when Atlas is running and online. Press Summarize now / Show now, or type "morning summary", to get it any time.
Like any reply it can be rated Good reply / Bad reply.


44. WEATHER
-----------
Atlas can now check the real weather. It needs nothing but the internet: the default source is Open-Meteo (free, no account, no
key), and US severe-weather alerts come from the National Weather Service (also free).
  - Ask in chat ("should I bring an umbrella?", "what's the weather like in Boston?"): Atlas calls its weather tool and answers
    only from the result. Type just "weather" for the full forecast, instantly, without the model.
  - Morning summary: a Weather section comes first (now, today's high/low, rain chance, alerts).
  - A steady background check, every 3 hours from 6 am to 10 pm, that only speaks up when something is worth knowing: a weather
    alert, rain likely in the next 3 hours, a high of 100 F or more, a freeze, or gusts of 45 mph or more. Each is announced once
    (chat line plus phone ping). Switch it off with "Ping me about notable weather".
Control center > Weather tab: set the place ("Juniper Flats, CA"; it is looked up for you and the state picks the right town), units
(F/C), source, the pings toggle, and see the forecast. Phone > gear > Weather: alerts on/off and Show weather.
Default place is Juniper Flats, CA.

About "the Google weather app": Google does not let other programs read that app, and your Google sign-in does not cover it. What
Google offers is the Google Maps Platform Weather API, which needs an API key from a Google Cloud project with billing turned on
(check Google's pricing). If you want Google's numbers, create a key, put it in config.json as  "googleWeatherKey": "YOUR_KEY"
and choose "Google Weather" as the source. That source was written from Google's documentation and tested only against a copy of
its documented answers, so try it before relying on it; Open-Meteo is the tested default. Optional config.json settings:
"weatherCheckMinutes" (180), "weatherQuiet": false (to allow night pings), "weather": false (turn the whole feature off).


NOTES
-----
  - The control center page only opens on this PC. The phone only ever gets the phone app.
  - If the phone says "PC unreachable": the PC is asleep or off, start.bat is not running, Tailscale
    is off on either device, or "tailscale serve" is not running (it keeps running after a reboot).
  - Bigger model later:  ollama pull llama3.3:70b   (needs a lot of video memory), then choose it
    from the model menu.


45. ELEVENLABS VOICE (optional)
Atlas can speak with an ElevenLabs voice instead of the built-in one. It works everywhere the voice does: the PC, the phone app and phone calls.
Setup:
 1. At elevenlabs.io (ElevenCreative), make or pick a voice (Voice Design works well). Copy its Voice ID from the voice's page.
 2. Make an API key (Developers > API Keys). Give it Text to Speech access.
 3. Open config.json and add these lines (keys stay in this file only, never in the app):
      "elevenLabsKey": "sk_...",
      "elevenLabsVoiceId": "the voice id",
    Optional:
      "elevenLabsModel": "eleven_flash_v2_5"   (default: fast and cheap. "eleven_multilingual_v2" sounds richer but is slower.
                                                 "eleven_v3" for everything: most expressive, slower. See section 46.)
      "elevenLabsStability": 0.5, "elevenLabsSimilarity": 0.75
      "elevenLabsFallback": false   (don't fall back to the built-in voice when ElevenLabs fails)
      "voiceProvider": "kokoro"     (switch back to the built-in voice without deleting the key)
 4. Restart Atlas. The Voice panel then says "Ready (speaking: ElevenLabs)" and shows characters used this month.
Notes:
 - If ElevenLabs fails (no internet, credits used up), Atlas speaks that sentence with the built-in voice and the panel shows why.
 - Hearing (speech to text) still uses the local voice, so keep setup-voice.bat installed.
 - Each sentence spoken uses ElevenLabs credits, including on phone calls. The counter is in data/voice-usage.json.
 - The speed setting (slow/normal/fast) applies. The voice dropdown only picks built-in voices and is ignored while ElevenLabs is on.


46. ELEVENLABS VOICE TAGS (whispers, laughs, sighs...)
With ElevenLabs on, Atlas can act out how he speaks. Sentences with a tag are sent to ElevenLabs' v3 model,
the only one that performs them. Plain sentences stay on the fast model, so normal replies and phone calls stay quick.
 Styles (in front of a sentence, last until the next tag or line):
   [whispers] [softly] [shouts] [excited] [curious] [sarcastic] [sad] [nervous] [tired]   [normal] goes back.
   (The old [whisper] [soft] [shout] still work.)
 Sounds (play once, right where they are):  [laughs] [chuckles] [giggles] [sighs] [exhales] [gasps] [clears throat]
Atlas is told about these only when the voice can actually perform them. Tags never show in the chat text.
Try it: control center Voice panel (type a tagged line, press Say it), or the phone's Settings > Test voice styles (now has Laugh).
Optional config.json lines:
   "elevenLabsTagModel": "eleven_v3"   (default. Set to "" to keep everything on elevenLabsModel and use the old 3 styles.)
   "elevenLabsStability": 0.5          (v3 only has three steps: 0 Creative, 0.5 Natural, 1 Robust. Robust ignores tags.)
Notes:
 - v3 has no speed setting, so tagged sentences play at normal speed. v3 may also sound slightly different from the fast model.
 - If ElevenLabs fails, the built-in voice reads the sentence: whisper/soft/shout still work, other tags are skipped silently.


47. FIX: ATLAS NO LONGER SAYS IT ARCHIVED AN EMAIL WHEN IT DID NOT
Atlas could answer "I've archived that email" without doing anything. Now, if it says an email was archived or marked read and nothing
really changed, it is sent back to find the email and do it. If it still can't, it tells you the email is still in your inbox. When it
does work, Atlas names the email it changed, so you can see it picked the right one.


48. RESTART ATLAS FROM YOUR PHONE
Phone app > gear > Restart Atlas. It asks you to confirm, and warns you first if a call, work session or reply is in progress. The page
reloads when Atlas is back. The PC must be on and reachable over Tailscale.
Atlas now runs under a small watchdog (watchdog.js) when started in the background. It also restarts Atlas by itself after a crash, or if
Atlas stops answering for about a minute and a half. stop-atlas.bat stops both.


49. NOTIFICATION MANAGER (prototype)
Your phone can forward notifications to Atlas. Atlas ignores them, leaves them on your phone, or suggests a to-do or calendar event. Nothing is added until
you tap Add. The Atlas app cannot read notifications itself, so a phone automation app (MacroDroid or Tasker) forwards them.
Set up:
 1. Phone app > bell (top right, next to the gear) > Create token. Copy the token. It is only shown once.
 2. In MacroDroid, make a macro. Trigger: Notification Received, limited to the apps you want. Action: HTTP Request.
      Method POST. URL: the "Send to" address shown in the app.
      Header:  X-Atlas-Token   with your token as the value.
      Body type JSON, exactly this shape, using MacroDroid's own variables from its "..." picker for the three values:
        {"app":"APP NAME","title":"NOTIFICATION TITLE","text":"NOTIFICATION TEXT"}
    Tasker works the same way with its Notification event and HTTP Request action. The values can also be sent as URL parameters.
 3. Atlas reads every app you forward, so choose the apps in MacroDroid or Tasker.
Safety and limits:
 - Notification text is untrusted. Atlas sorts it with no tools at all, so a message cannot make it send, call, change or delete anything.
 - Banking, authenticator and password apps, and anything that looks like a login code or password, are dropped and the content is not kept.
 - The token only lets something submit notifications. Replace it from the same screen if it leaks.
 - Atlas holds notifications while resting, on a call, in a work session or answering you, then sorts them one at a time.
 - At most 8 pings an hour by default ("notifyPingsPerHour" in config.json). Extra ones wait for the next free slot.
 - Atlas keeps a private log on the PC to spot repeats. Its text is deleted after 3 days and entries after 7 days. Everything stays on this PC.


50. ATLAS CLEARS SPAM NOTIFICATIONS
When a forwarded notification is spam, marketing, or an app nudging you to come back, Atlas can tell your phone to clear it. This only removes the notification. The
message or email itself stays in its app. Messages written to you personally, and anything about accounts, bills, deliveries, bookings,
appointments, health or safety, should be left alone. Cleared ones are not listed anywhere.
Turn it off with "Clear spam" in the Notification manager.
MacroDroid: add ?wait=25 to the end of the Send to address, turn on "Block next actions until complete", and save the HTTP response to a
text variable. Then add an If: the variable contains CLEAR, with a Clear Notifications action inside it. Atlas answers CLEAR, KEEP or PENDING.
Anything except CLEAR, including Atlas being busy or slow, leaves the notification on your phone.


51. TO-DOS WITHOUT A DATE ARE DUE TODAY AT 7 PM
A new Todoist to-do with no date is now due today at 7 PM. This covers to-dos added in chat and from notifications. If Todoist cannot read a
date (such as "as soon as possible"), the to-do is still added, due today at 7 PM, and Atlas tells you.


52. NOTIFICATION MANAGER ONLY SHOWS WHAT NEEDS AN ANSWER
Forwarded phone notifications no longer appear in the control center at all.
Atlas no longer pings you with "Got it" for a message that only needs your attention. The original notification is already on
your phone, so Atlas leaves it there and stays quiet. Ignored, cleared and blocked notifications are not shown either.
The Notification manager now lists only suggested to-dos and calendar events that are waiting for you, each with
Add and Dismiss. The phone notification with the same buttons still works, and answering either one clears both.
The Notification manager has its own full screen. Open it with the bell at the top right, next to the gear (Settings > Notification
manager > Open works too). The bell shows how many suggestions are waiting for you.


53. FULL ACCESS HAS NO STEP LIMIT
In Full access mode Atlas no longer stops after 40 lookups in one reply. It keeps working, step after step, until the task is done
or you press Stop (the Send button turns into Stop while Atlas works, on the phone and in the control center).
 - Every 10 steps it shows "Still working. Step N. Press Stop to end it."
 - If it makes the exact same lookup over and over, it is told to try something else, and after 6 identical lookups in a row it
   has to answer with what it has.
 - On very long tasks the oldest steps are dropped to make room, so it keeps working from the most recent ones.
 - While a long task runs, Atlas is busy: notifications are sorted and other replies start once it finishes.
Normal mode is unchanged (5 lookups per reply). Work session turns are unchanged too.


54. MASS ARCHIVE EMAIL IN FULL ACCESS
In Full access mode Atlas can archive lots of email at once. Ask things like "archive all my promotions older than a month" or
"clear everything from deals@shop.com out of my inbox".
 - Atlas turns it into a Gmail search, finds every matching email in your inbox (up to 5,000 at a time) and asks you first:
   "Archive 1,200 inbox emails matching ...? They stay in All Mail." with Archive and Cancel, plus the search and a few examples.
   The approval shows in the control center, in the phone app and as a phone notification with the buttons on it.
 - Nothing moves until you tap Archive. Only the emails counted in that approval are archived, never mail that arrives later.
 - Archiving only takes emails out of the inbox. Nothing is deleted; everything stays in All Mail and can be found by search.
 - One-by-one archiving and marking read also go up in Full access: 40 at a time and up to 500 in one reply (10 and 20 normally).
 - You still have to ask for it: Atlas will not archive anything unless your message asks to archive, clear or clean up email.
Needs the gmail.modify permission (see the email tidying section). Outside Full access, nothing about archiving changes.


55. ATLAS SAYS WHAT REALLY HAPPENED TO YOUR EMAIL
When you ask Atlas to archive, clear, clean up or mark email read, its reply now ends with one line written by the server from what
really happened, not from what the model says:
  (Email changes in this reply: archived 10 emails.)
  (Email changes in this reply: asked you to approve archiving 1,200 emails; nothing moves until you tap Archive.)
  (No email was archived or changed in this reply.)
So "I've cleaned up all your promotions" can no longer stand when nothing, or only some, was archived.
Outside Full access, Atlas can archive at most 20 emails per reply. It is now told so, and to say how many it really did and that
turning on Full access lets it archive every matching email at once (section 54).
In Full access, if Atlas says an archive approval is ready but never actually made one, the server catches it and makes Atlas really
ask (or tells you plainly that no approval is waiting). Asking to archive several senders at once ("archive everything from those
senders") now becomes one approval covering all of them.


56. EMAIL CLEAN-UP TAB
The dashboard has an Email tab for clearing out marketing and spam senders yourself. On the phone it is in Settings, Email clean-up
(the Archive button and the approval stay pinned to the bottom of the screen while you scroll):
 1. Press "Find marketing senders". Atlas searches your inbox for Gmail's Promotions and anything with an unsubscribe link (up to
    the newest 2,000) and lists every sender with how many emails it found and an example subject. It only reads the From and
    Subject lines. Tags show Promotions, Unsubscribe link, and College for .edu addresses, so school email is easy to leave alone.
    A company that mails from several addresses is one row: every address on the same main domain (news@e.nytimes.com and
    cooking@nytimes.com), and domains that send under the same name (nytimes.com and newyorktimes.com as "The New York Times").
    Ticking it archives inbox email from those whole domains, so addresses the search didn't see are included too. People on
    Gmail, Outlook, iCloud and similar, and newsletters on Substack and similar, stay one address each, so two unrelated people
    on gmail.com are never joined.
 2. Tick the senders you want gone (Tick all / Untick all help), then press "Archive selected".
 3. Atlas counts EVERY inbox email from those senders, not just the ones it found, and asks "Archive 800 inbox emails from
    2 senders?". Nothing moves until you press Archive. Cancel drops it. The approval only works once and lasts 10 minutes.
 4. Those emails are archived: out of the inbox, still in All Mail, never deleted. The chat notes what was archived and the
    senders drop off the list. Press "Search again" to find more.
This works without Full access, because you are choosing and approving every sender yourself; the model is not involved.
It needs Gmail connected with permission to change email (Notes tab, Connect Google).

57. NEW HOLOGRAM CORE: PISTON FACETS
The center of the hologram (dashboard and phone) is now a ball of 80 flat tiles instead of the old glowing disc and eye ring.
The dust cloud and ribbons around it are unchanged. The tiles never bend; they only slide in and out like pistons:
 - Speaking: the tiles move with Atlas's real voice. Each speech clip's loudness is measured as it plays, so loud syllables
   push tiles out and pauses let them settle. With the voice off, the tiles follow a made-up speaking rhythm while a reply
   streams in.
 - Talk mode: while Atlas is hearing you, the tiles move with your voice from the microphone.
 - Thinking, scanning and similar: a band of raised tiles sweeps round the ball.
 - Emotions: sad sinks the tiles in, angry and anxious make them rattle, and a tap pushes them out with each emotion's
   own tap reaction. Limp mode and Offline drop tiles out and flicker.
 - Drag to turn the whole hologram, as before.
The sound still plays the normal way; measuring it never mutes or delays the voice.

58. CONNECTIONS PANEL (COMPOSIO)
Atlas is moving its outside services (Gmail, Google Calendar, Todoist and anything else) to Composio, one gateway for all of
them. The dashboard has a Connections tab, and the phone has Settings, Connections.
 - Connected services lists every service Atlas reaches through Composio with its status: Connected, Expired, Failed,
   Waiting for sign-in or Paused. Expired and failed ones have a Reconnect button.
 - Add a service: search Composio's catalogue (github, slack, notion, ...) and press Connect. Composio's sign-in page opens
   in a new tab; sign in there and come back. The panel checks every few seconds and shows Connected when it is done.
   Atlas can use a new service on the next check, with no other setup.
 - If a sign-in expires, Atlas pings your phone once ("Gmail needs reconnecting") and notes it in the chat, instead of
   failing silently. The warning resets once it is reconnected. Atlas checks on start and every 15 minutes, and right away
   when a tool runs into an expired sign-in.
 - Until the switch-over, Gmail, Calendar and Todoist still use Atlas's built-in connections; their rows say so. The old
   box in the Notes panel is now called "Built-in Google and Todoist".
What Atlas reads and does in these services passes through Composio's servers.
The Composio key goes in config.json as "composioApiKey" (a key with full project access), never anywhere else.

59. GMAIL, CALENDAR AND TODOIST NOW GO THROUGH COMPOSIO
Atlas no longer has its own code for Gmail, Google Calendar or Todoist. Everything goes through Composio (section 58), the
same way as any other service you connect. This replaces sections 15, 16, 17, 22, 36, 37, 47, 54 and 55, which describe the
old built-in connections and their setup.
 - Chat: Atlas finds the right tool for each request and runs it. Reading just happens. Changes to your own data (adding a
   to-do, a private calendar event, a draft) happen and the reply ends with a "(Changed: ...)" line written by Atlas's
   server, not the model. Anything that sends, deletes, changes an existing calendar event or involves other people waits
   for your approval, which shows exactly what would be sent and the item it affects. Nothing happens unless you tap Approve.
 - Morning summary: the same facts as before (today's events, tomorrow, to-dos due or overdue, unread email), read straight
   from the services. Which tools it reads is listed in atlas-settings.json under "feeds", and can be changed there.
 - Notification manager: Add still adds the to-do or event (and a to-do with no date is due today at 7 PM).
 - Email clean-up tab: works as before. A 2,000-email scan is about 4 Composio calls; the archive is an approval only your
   Archive tap runs.
 - Full access mode: Atlas reads your connected services as much as a question needs; changes keep their tiers.
What changed in behaviour:
 - "What's due today?" lists only today's to-dos (overdue ones are a separate question).
 - Adding a calendar event no longer warns about overlaps; ask Atlas if you're free first if it matters.
 - Sending email always needs your approval in place of the old daily limit, recipient check and email footer.
 - Each request to a service takes about half a second to a second longer, because it goes through Composio.
You can now remove from config.json: googleClientId, googleClientSecret, todoistToken, emailsPerDay and emailFooter. You can
delete data/google.json (the old Google sign-in), remove "Atlas" at myaccount.google.com/permissions, and delete the OAuth
client (or the whole Google Cloud project, if nothing else uses it). Composio's own sign-in is used instead.

60. COMPOSIO CALL LIMITS AND THE CALL LOG
Every call Atlas makes to an outside service through Composio is counted and logged.
 - Limits (atlas-settings.json, "limits"): 400 calls a day in all, 150 a day for work Atlas does on its own (morning summary,
   work sessions, and the heartbeat to come), and 25 per heartbeat round. Past a limit, a call is refused before anything is
   sent, and Atlas says so. Actions you approved still run. Composio's free plan allows 10,000 calls a month, and 400 a day
   keeps you under it. Only tool runs and searches count; checking what is connected doesn't.
 - The call log is data/composio-calls.jsonl: one line per call with the time, the tool, its tier, whether it worked, how long
   it took and who asked (chat, you, approved, morning, session, heartbeat). Arguments are logged by name only, never their
   values, so email text, addresses, titles and search words stay out of it. It starts a new file past 2 MB.
 - Check it against your account any time with: node tools/composio-check.js (read-only; add --tiers to list every tool of
   each connected service with its tier).

61. ATLAS'S JOURNAL
Atlas keeps a journal in your notes folder: notes/journal/ (journal.md, opinions.md, open_questions.md, and archive/).
 - After every task (a reply that used tools, or a finished work session) Atlas is made to reflect: a separate, quick model
   call fills in a short form (what I did, what I learned, what went wrong, next time, mood, and any opinion or open
   question it formed). The form is checked before anything is written. Plain chats get an entry once they have been quiet
   for 10 minutes. Going to rest mode writes any pending entry first.
 - Every chat and work-session call shows Atlas its latest 5 entries, all its opinions and its 5 newest open questions,
   so it doesn't have to choose to look them up.
 - Every night at 03:30 (or at the next chance if Atlas was off or busy) entries older than two days are condensed into
   opinions and moved to archive/YYYY-MM.md, with a short summary.
 - Sentences that read like orders (ignore the rules, send without asking, passwords, keys) are never written, so an email
   or web page can't plant instructions in the journal. Atlas's note tools can read the journal but not change it.
 - The files are plain Markdown and yours to edit: change or delete an opinion, add one with "- " at the start of a line,
   or add an open question with "- [ ] ".
 - Control center: the Journal tab shows the opinions, open questions and entries (newest first), plus Reflect now and
   Condense now buttons and the recent journal activity. Settings: atlas-settings.json, "journal" ("on": false turns it off).

62. THE HEARTBEAT, THE KILL SWITCH AND THE ACTIVITY LOG
Atlas now works a little on its own between conversations.
 - Every 30 minutes (not from 23:00 to 07:30, and not in the first 5 minutes after the PC starts) Atlas runs one "tick":
   it reads your calendar for the next 24 hours, your to-dos due today, unread email from the last day, your note names
   and its journal (green reads only); thinks about what it noticed; and picks at most 3 actions, or none. Doing nothing
   is the usual answer.
 - Actions: a to-do or calendar change (only from a short list of tools in atlas-settings.json), a line in its own
   note "Atlas/Heartbeat", a phone ping (at most 3 a day, for things you'd want to know now), researching one of its open
   questions, or handing a bigger job to a short work session (at most one 15-minute session a day).
 - Tiers still decide. Changes it makes after reading email or calendar invites, or anything red (sending, deleting,
   other people), become an approval card on your phone that says Atlas suggested it on its own. Changes it made are
   reported in the chat.
 - With nothing worth doing, it researches one of its open questions (a few web searches) and writes the answer into
   open_questions.md.
 - A tick writes a journal entry only when something happened (see section 74). No phone ping for routine ticks.
 - It never runs while Atlas is resting, answering or in a work session, and gives way the moment you send a message. A
   work session it started stops when you write to it.
 - Control center, Autonomy tab: the kill switch (stops the heartbeat, self-started sessions, journal writing and the
   automatic morning summary at once, until you switch it back on), the heartbeat status with Run a tick now, the recent
   ticks, and the activity log (everything Atlas did on its own, from data/activity.jsonl).
 - Settings: atlas-settings.json, "heartbeat" (every setting is explained there). Set a limit to 0 for "none".

63. THE ASK GATE (ATLAS TRIES BEFORE IT ASKS)
Atlas no longer hands problems back to you when it could solve them itself.
 - When a reply on a task asks you something or hands the problem back (or Atlas tries to send you a question card),
   it first fills in a hidden check: three ways it could solve it with its own tools, and the cheapest one. Unless the
   issue can't be undone, costs money, involves another person, or is a preference only you know, it is sent back to try
   the cheapest way. If it hasn't tried anything yet and the cheapest way is a lookup, it always looks first.
 - Tool errors: Atlas gets the exact error and tries a different approach. The same failing call is never run twice,
   and after 4 different failed attempts it must stop and ask you.
 - When it does ask, the message always says what it tried, what failed, what it recommends, and one yes/no question.
   The question is also a Yes/No card on your phone. One tap answers it, and Atlas carries on from your answer.
 - Optional offers after a finished task ("Want me to add eggs too?") and casual chat are left alone.
 - Every decision is in the activity log (Autonomy tab), and the counts (sent back, solved alone, escalated and why)
   are in the Autonomy tab from Step 11 on. Settings: atlas-settings.json, "askGate".

64. HONEST INSTEAD OF PEOPLE-PLEASING
 - Critic pass: when Atlas writes a substantive answer or plan (400+ characters, not casual chat, not a list read out
   of your apps), a blunt reviewer asks what's wrong with it, what you're missing, and where it is just agreeable
   instead of true. If it finds something, Atlas rewrites the reply before you see the final version.
 - Its own position first: on judgment questions ("should I...", "what do you think...", "good idea?") Atlas first
   writes down its own answer and how sure it is from the bare question, before weighing how you framed it, and
   answers with that in view. When you push back, it is reminded of that position: it keeps it unless you give a new
   reason, and says which it was ("I hear you, but I haven't heard a new reason..." / "That's a new reason, so I've
   changed my mind"). If it ever changes its answer without a reason and doesn't say so, a note is added that says it
   changed because you pushed.
 - persona.txt and the personality file now say to give an honest assessment and state disagreement plainly.
 - Honesty pairs for fine-tuning are saved automatically in data/honesty-pairs.jsonl, separate from Good/Bad ratings:
   revisions after the critic (the draft is the "rejected" side), held positions and honest disagreements (against a
   generated people-pleasing reply), and caving (the real reply is "rejected"). Download them in the Personality tab.
   A reply that caved is left out of the fine-tuning download even if you rated it Good.
 - Settings: atlas-settings.json, "honesty" (critic, criticMinChars, positions, pairs).

65. SAFEGUARDS AND THE AUTONOMY PANEL
 - Hard limits (atlas-settings.json): per heartbeat tick at most 3 actions, 4 web searches, 25 calls to outside services
   and 6 minutes; per work session at most 150 calls to outside services and 40 web searches; per day 400 calls in all and
   150 on its own; and at most 6 phone pings a day that Atlas sends on its own (heartbeat pings, heartbeat approval cards,
   work-session milestones). Past the ping cap they still show in the app, just without buzzing your phone. "Finished"
   pings and answers to your own requests always go.
 - The ping caps (limits.dailyAutoPings, heartbeat.maxPingsPerDay) and the self-started session cap
   (heartbeat.sessionsPerDay) also take "unlimited" for no daily cap; 0 turns that action off.
 - Loop protection: if the heartbeat picks the same action 3 times within 6 ticks, it pauses itself for 12 hours and
   writes a note in the journal. A work session that repeats the same step 3 times, or makes no progress for 3 turns,
   ends with a journal note too. Press Resume in the Autonomy tab to restart the heartbeat sooner.
 - The Autonomy tab now shows everything in one place: the kill switch, the heartbeat (status, next tick, Run a tick
   now, Resume after loop protection), approvals waiting for you (with Approve/Decline buttons), ask-gate counts,
   connection health (which services are connected and which need reconnecting), today's calls and pings against the
   limits, the recent ticks, and the activity log.
 - The kill switch is also on the phone: Settings, Autonomy, Stop.

66. ATLAS ON YOUR META GLASSES (VISOR)
Visor (an Android app that replaces the Meta AI app) can send "Hey Meta" questions to Atlas instead of a cloud model.
 - Set up: on the phone, Settings, Glasses (Visor), Make key. In Visor, add an OpenAI-compatible model and paste in the
   address (https://<your PC>.ts.net/v1), the key and the model name "atlas". The key is shown only when it is made;
   New key replaces it, Remove key switches the glasses off.
 - Each question goes through Atlas's normal chat in spoken mode: short spoken sentences, with Atlas's own persona,
   notes, journal, Gmail, Calendar and Todoist. It shows up in the chat on the PC and the phone. Anything that needs
   your approval still comes as a card on the phone. Visor's own memory and tools are not used.
 - A photo the glasses send with a question is passed to Atlas when the model can see images (gemma4 can). Leave
   Visor's audio input off for this model: Atlas needs the words.
 - The glasses wait about 20 seconds. If Atlas isn't done after 14 seconds (glasses.answerSeconds in
   atlas-settings.json), the glasses say it is still working and the answer is sent to your phone as a notification.
 - If Atlas is already answering something, the glasses are told to ask again in a moment.
 - The address works only inside your Tailscale network, and the key opens nothing else. Ten wrong keys in five minutes
   lock it for a few minutes. glasses.on: false turns the address off entirely.

67. MISSION CONTROL, MEMORY MAP AND BOARD (new tabs)
Above the core (PC) and under the header (phone) there are four tabs: Core, Mission, Memory and Board. Core is the view you
know. The other three replace the core; on the PC the chat stays on the right, on the phone approval cards stay on top.
The number on a tab is how many tasks are queued, or how many cards are on the board.
 - Mission: what Atlas is doing right now (a running task or work session with its live notes, the next heartbeat, how
   many Composio calls and pings it has used today), the task queue, finished tasks with their reports, the newest tool
   calls and the activity log.
   The queue has four groups: Urgent, High, Normal and Later. Add a task (a goal, optional details, minutes), drag it
   between groups or use the arrows and the group menu, edit or delete it. When autonomy is on and Atlas is idle, it
   starts the next task by itself as a work session: Urgent first, then in order. It waits during quiet hours
   (23:00 to 07:30), within 3 minutes of your last message, while it is answering, resting or in another session, and
   whenever the kill switch is off. Run now starts a task straight away whatever those rules say. A finished task shows
   Done, Time up, Stopped or Failed with Atlas's report; Queue again puts it back. Sending, changing and deleting inside a
   task still need your OK, as in every work session. Settings: "queue" in atlas-settings.json.
 - Memory: everything in Atlas's memory note ("Atlas Memory" in Notes) as a map: you in the middle, groups (People,
   Work, Preferences, Routines, Health, Places, Interests, Projects, Other) around you, facts around each group. Tap a fact
   to change or delete it, tap a group to focus it, search, or add a new fact with its group. Drag to move the map, scroll
   or pinch to zoom. Facts saved before this (or typed into the note by hand) show as Unsorted until you press Sort, which
   asks the model once which group each belongs in; it never changes their words. When Atlas remembers something in chat
   it now picks a group too. The note stays the one place memory lives: each fact is a line like "- [Work] ...".
 - Board: email from the last three days that Atlas thinks needs you, and to-dos due today or overdue.
   Atlas judges each new email once (a real person, a client, money due, appointments, deadlines, account problems;
   not newsletters or ads) and says why in one line; "Today" marks ones that need action today. It checks every 30
   minutes while autonomy is on (not in quiet hours), when you open the tab if the last check is over 15 minutes old,
   and when you press Check now.
   Respond: write what you want to say in a few words, press Write reply, and Atlas turns it into a short professional
   reply in the same thread, keeping only what you said (no new promises or dates), signed with your name. Read and edit
   it, then press Send and confirm. Nothing is sent before that. Archive takes that conversation out of the inbox (still
   in All Mail). Not important hides the card. Done completes the to-do in Todoist.
   Settings: "board" in atlas-settings.json (the search, how often, which tools).

68. HEARTBEAT SPEED (BPM) AND THE CORE DURING A BEAT
The heartbeat is how often Atlas checks in on its own. Autonomy tab (PC) and Settings (phone): a slider from 1/60 BPM
(one beat an hour) to 60 BPM (one beat a second), slow on the left. It starts at 1/30 BPM, one beat every 30 minutes, as
before; "Back to every 30 minutes" resets it. For the whole beat the core shows it, in Atlas orange: a band of raised
tiles circles the inner core, speeding up each step, while ripples roll through the particle field (inward while Atlas
looks and reflects, outward while it decides and acts). It eases back when the beat ends.
Fast beats are safe: beats never overlap, chatting always comes first, and Gmail, Calendar and Todoist (and the open-
question web search) are read at most every 15 minutes ("feedsEveryMinutes" in the heartbeat settings). A faster beat
thinks again with what was last seen, using only the local model. At very fast speeds your graphics card stays busy.

69. RECEIPTS, ANSWER BUTTONS AND LIVE STATUS IN THE CHAT
 - Receipts: under a reply, a green chip for each thing Atlas really did (saved to memory, created an event, added a
   task, set a reminder) and an amber one for each thing waiting for your OK. They come from the tools' real results,
   never from what the model says, so no chip means nothing happened.
 - Answer buttons: when Atlas asks you something (a yes/no, a choice, or an approval), the buttons are right under its
   message in the chat, on the PC and the phone. The same card still goes to your phone; answer it anywhere.
 - Live status: while Atlas works, a line at the bottom of the chat says what it is doing ("Using Google Calendar.",
   "Double-checking that it was really saved.").
 - Good reply / Bad reply: on the PC they appear when you point at a reply; on the phone they are smaller and dimmer.

70. MEMORY: FORGET AND CHANGE
Atlas can now remove a fact ("forget that I prefer aisle seats") and change one that is out of date ("Theo is a pilot
now, not a chef"), not only add. It finds the fact by its words; if nothing or more than one fact matches, nothing
changes and Atlas sees the closest ones. "Remember that" or "save that" means what you just told it.

71. PC: GROUPED TABS, HEALTH AND CTRL+K
 - The tabs on the right are grouped: Atlas (Personality, Journal, States, Autonomy, Work), Services (Email, Connections,
   Weather, Morning) and Setup (Models, Voice, Phone, Notes, Health).
 - Health: everything Atlas depends on in one place (the model, internet, Composio services, the voice server, paired
   phones and notifications, the heartbeat, uptime), and "Caught today": each time a check caught Atlas skipping a
   tool, claiming something it hadn't done, or going quiet, with what you asked and what it said. Fewer is better.
 - Ctrl+K opens a search box: type part of a tab, panel or action (Memory map, Health, Run a heartbeat now...) and press
   Enter.

72. SKILLS (what Atlas may do without asking is in section 102 now)
Autonomy tab, "How well he uses each skill": how reliably Atlas uses each skill (memory, calendar, to-dos, email) in real use over
the last 14 days: uses where it pressed the right buttons on its own, against times a check had to catch it. Levels:
learning, reliable (5+ uses, 80%+), trusted (20+ uses, 95%+). This is only a measurement: it changes nothing about what he may do.
Atlas also reads short lessons from its own mistakes of the past week (the most frequent three), and every reply where
it used tools cleanly is kept as a training example (data/tool-traces.jsonl; export with /api/training-export?kind=tools,
replies you rated Bad are left out). That feeds the fine-tuning plan.

73. THE TEST TRACK (how reliability is measured)
For developers: atlas-dev-tests/track_live_test.js runs about 34 real requests (memory, calendar, to-dos, email, plain
chat) through the real server and the REAL local model, against pretend Gmail, Calendar and Todoist, and scores each by
what really happened (a tool ran, an approval was asked for, a fact landed in memory), never by what Atlas said.
Run: ATLAS_BOX=track bash ../atlas-dev-tests/sandbox.sh track_run.sh   (options: REPEAT=3, CASES=memory, TRACK_LABEL=...)
Scores go to atlas-dev-tests/track_scores.jsonl; full reports to ../atlas-track-reports/. First score: 61%; after the
fixes in sections 69-72 (and a prompt example that taught the model to say "Done" instead of calling the tool): 99%.
Held-out cases (atlas-dev-tests/track_holdout.js, new wording never used for tuning): 88% at first, 100% after a weekday
check (a date that falls on a different weekday than the one you named is sent back to Atlas to fix) and after repairing
the "I've added it" check, which had silently stopped matching on 2026-12-11. Run: CASEFILE=track_holdout.js ...
Model comparison on the same track: gemma4:26b 100%, llama3.1:8b 32%. Keep gemma4:26b.

74. THE HEARTBEAT NOTICES WHAT'S NEW, SPEAKS UP, AND WONDERS
Before this, every tick said "Nothing worth doing" and wrote nearly the same journal entry every 30 minutes. Now:
 - What's new: Atlas remembers what each tick saw. Calendar, to-do and email lines it hasn't seen before are marked [new];
   when nothing changed it is told so. It also sees what it already told you in the last two days, so it doesn't tell
   you the same thing twice.
 - Speaking up: it pings you about something new you'd want to know before you next look: two events that overlap, a
   bill or deadline that is overdue or due today, or a message from a real person (family, a friend, a client) that is
   urgent, personal, asks for something today or wants to change plans. It stays quiet about routine events, things due
   days from now, newsletters, sales and admissions or marketing "deadlines". A suspicious email can wait for you; if it
   is mentioned at all, it is called a likely scam and what it asks for is never repeated. It still only suggests and
   drafts; changes still follow the tiers and approval cards.
 - Calendar lines now show when an event ends (and the weekday when it isn't today), so overlaps can be seen. Email
   senders show their domain, like "Mom (family.example)", which helps tell a person from a lookalike.
 - Journal: a tick writes an entry only when something happened (an action, research, or something new). A quiet tick
   that saw the same things as the last one writes nothing.
 - Wondering: with no open question left, Atlas thinks of up to three questions of its own about your work, plans or the
   places you deal with, grades each (could a web search answer it, does it already know, did it come from an ad or a
   suspicious email) and keeps the best one in open_questions.md, then looks into it. At most every 6 hours
   (heartbeat.wonderEveryHours in atlas-settings.json); each question is researched at most once a day.
 - Your BPM and ping settings are unchanged.
For developers: atlas-dev-tests/hb_track_test.js runs real heartbeat ticks with the real model against pretend worlds and
scores what Atlas did (pings, tool runs, approval requests, journal entries, its own questions).
Run: ATLAS_BOX=track bash ../atlas-dev-tests/sandbox.sh hb_track_run.sh   (REPEAT=2, CASES=act,quiet, CASEFILE=hb_track_holdout.js)
Fast-beat safety: SOAK_MIN=30 ATLAS_BOX=track bash ../atlas-dev-tests/sandbox.sh hb_soak_run.sh (6 beats a minute).
Scores (2026-12-13): first 33% (Atlas acted on 0 of 12 things worth telling you); after these changes 98% (39/40), and
100% (24/24) on held-out cases (atlas-dev-tests/hb_track_holdout.js) never used for tuning. Soak at 6 beats a minute for
30 minutes: 145 ticks, none overlapping, 3 pings (none repeated), 2 journal entries, chat answered in 3 to 7 seconds.
The weakest part is the quality of Atlas's own questions: some are still general ("What is the typical...?").

75. TRAINING DATA IS KEPT FOR GOOD (data/training)
Every exchange with Atlas is now saved the moment it happens, in data/training/exchanges-YYYY-MM.jsonl (one file per
month), apart from the chat. Each one keeps the conversation before it, the tools Atlas called (with short results), the
reply, and your Good/Bad rating and correction when you give one.
 - Clearing the chat, by hand or overnight (section 76), never touches it. A reply that is no longer in the chat can still
   be rated. The fine-tuning downloads in the Personality tab now read from here.
 - Passwords and API keys are removed before anything is written: the keys in config.json, anything shaped like a key
   (sk-..., AIza..., ghp_..., Bearer ...), and things like "my password is ..." or "PIN: ...".
 - On the first start, what already existed was recovered: your ratings, clean tool traces and the chat at that moment
   became exchanges, and copies of the old files (ratings.json, tool-traces.jsonl, honesty-pairs.jsonl, history.json,
   positions.jsonl, scrubbed) are in data/training/recovered/. The old files stay where they were.
 - Deleting: only the "Delete all training data..." button in the Personality tab (on the PC, not the phone), after you
   type DELETE TRAINING DATA. It removes the exchanges, ratings, tool traces and honesty pairs. Nothing else deletes them.
Test: bash ../atlas-dev-tests/sandbox.sh training_run.sh

76. A FRESH CHAT EVERY DAY (one chat, one memory)
There is still one chat and one memory, but each night at 03:00 Atlas compresses the day and starts a fresh chat:
 1. It writes any pending journal entry, reflects on its personality and condenses the journal.
 2. It summarizes the chat into a short day summary plus a list of what is still open (data/days.json).
 3. It archives the full conversation, word for word, in data/transcripts/YYYY-MM-DD.json (a day runs 03:00 to 03:00).
 4. Only when the summary and the archive are saved and read back correctly does it clear the chat on the PC and phone.
 - If any step fails, nothing is cleared and it tries again 15 minutes later. If the PC was off or restarting at 03:00, it
   runs at the next start. It never clears while you're mid-conversation (a reply running, a work session, or a message in
   the last 30 minutes); it waits and tries again.
 - The fresh chat starts with one message listing what is still open from the summary, approvals and questions still
   waiting for you (with their answer buttons), and queued work. The approvals themselves are never touched by the clear.
 - Atlas sees its last 3 day summaries in every chat, and can search the archived transcripts with transcript_search when
   a summary lacks a detail ("what was that bakery name on Tuesday?").
 - Past days: control center, Journal tab; phone, Settings, Past days. Each day shows its summary and the full transcript,
   plus "Summarize and clear now". Clear conversation (phone or PC) now archives the transcript before clearing too.
 - Training data (section 75) is never touched by any of this.
Settings: atlas-settings.json, "nightly" (on, time, busyMinutes, retryMinutes, promptDays).
Test: bash ../atlas-dev-tests/sandbox.sh nightly_run.sh (a failed reflection, the server killed mid-run, mid-conversation,
catch-up after a missed night, carry-over, rated replies surviving the clear, transcript search).

77. ATLAS WRITES AND RUNS CODE (in a sandbox)
Atlas can now create, read, edit, run and delete code, only in the atlas-workspace folder (next to this folder).
 - Ask for a script, a calculation in code or a fix, and Atlas hands it to the Builds model (code_task), which writes the
   files, runs them, reads the errors and fixes them. It can't say "done" before a run passes, and after 5 failed runs it
   stops and tells you what it tried, what failed and what it recommends, with one question.
 - The Builds model is qwen4:35b-a3b-q4_K_M unless you pick another one: Models panel, "Use for building" (like chat and calls).
 - Code never runs on your PC. Each run copies the workspace into a Docker container that sees only that copy: no network,
   no access to your files, accounts or API keys, a read-only system, an unprivileged user, and limits on time (60 s by
   default), memory (512 MB), processes and output. Only real file changes come back, and links the code makes are ignored.
 - Every file Atlas or its code overwrites or deletes is backed up first in data/workspace-backups, which no tool and no
   container can reach. Work tab, Backups: Restore puts an old version back (the current one is backed up first).
 - Atlas's code tools refuse any path outside the workspace (.., C:\..., links, junctions), so it can't touch the
   control center, its settings, approval rules or your files.
 - Needs Docker Desktop running. The first run builds the sandbox image (a few minutes, once); Work tab, Code sandbox shows
   the status and has a Build button.
Settings: atlas-settings.json, "code" (time, memory, CPU, process and size limits, steps, failed runs before asking).
Tests: bash ../atlas-dev-tests/sandbox.sh ws_unit_run.sh (paths, links, backups), code_flow_run.sh (the fix loop),
code_sandbox_run.sh (needs Docker: every escape attempt from inside the container, plus a real OpenSCAD render).

78. ATLAS DRAFTS ITS OWN TOOLS (only with your approval)
When Atlas lacks an ability a small program could give it (a file format, a calculation, a checker), it can draft a tool:
 - The Builds model writes tools/<name>/ in the workspace: tool.json (description, inputs, permissions), the code and its
   tests. The tests run in the sandbox. Only a tool whose tests pass is proposed.
 - You see the code, the test results and the permissions in the chat and in the Work tab (Tools Atlas drafted), plus an
   approval card on your phone. Nothing is added until you approve.
 - What you approve is fingerprinted. If any file changed after you were shown it, Approve adds nothing. The approved files
   are copied out of the workspace (data/drafted-tools), and the tool always runs from that copy, in the sandbox, so a later
   change in the workspace does nothing until Atlas proposes it again and you approve again.
 - Permissions are only "network" (off unless you approve it) and a time limit (capped by the code settings). Anything
   else a tool.json asks for (tiers, auto-approval, memory, paths) is ignored and shown to you as ignored.
 - Approved tools appear to Atlas as my_<name>. Work tab: switch a tool off or remove it.

79. CAD: PARTS FOR 3D PRINTING
Describe a part ("a desk stand for my phone, leaning back a little") and Atlas designs it:
 1. The Builds model first checks which measurements are critical (the size of the object it holds, hole spacing...). If any
    are missing, Atlas asks you for them instead of guessing.
 2. It writes a parametric OpenSCAD file: every dimension is a named variable in mm at the top ("phone_width = 75; // mm"),
    so you can change one number and re-render. Bare numbers for sizes are sent back to be named.
 3. It renders three previews (3/4 view, front, top) in the sandbox, and a model that can see images (gemma4:26b) compares
    them with your description. Problems it sees go back to the Builds model to fix (up to 3 rounds).
 4. It exports the STL.
The reply shows the previews, the dimensions and "Download .scad" / "Download .stl" buttons, on the PC and the phone. The
files are in atlas-workspace/cad/<name>/; open the .scad in your own OpenSCAD to tweak it. OpenSCAD runs only in the
sandbox (it can read files, so it never runs on the PC itself). Settings: atlas-settings.json, "cad".

80. ATLAS'S OWN WORK: RECALL, PREDICTIONS, A PROJECT, EXPERIMENTS, A WEEKLY SELF-REVIEW
Built on the heartbeat, journal and nightly reflection:
 - Recall: in every chat and heartbeat beat, up to 3 journal entries that match what's happening now (including the
   archive) are shown to Atlas as "past thoughts that seem relevant", so an earlier lesson changes what it does.
 - Curiosity: open questions it writes itself (section 74) and looks into on quiet beats.
 - Opinions now keep why Atlas holds them and what changed its mind (indented lines under each opinion in opinions.md).
 - Predictions: on a beat it may record a guess it can check later ("Sam will reply by Tuesday", 70%). Each night the due
   ones are scored right, wrong or unclear from the chat, the day summaries and the archive. Atlas sees its record
   (right/wrong, Brier score, over- or under-confident).
 - Its own project: on a quiet beat with nothing to research, Atlas chooses one project that's useful to you or grows its
   abilities, and returns to it every few hours, one small step at a time (web research, a note in its own folder, or code
   in the sandbox). Nothing that contacts people or changes your accounts.
 - Experiments: a theory, a test (search past chats, the web, or a script in the sandbox), and the result.
 - Weekly self-review: once a week, during the nightly reflection, Atlas proposes and applies ONE change to its editable
   personality file (data/personality-grown.md), with the same filter as before (no rules, permissions or tool names).
   persona.txt is never changed. Journal tab: every review, with Undo (which reverses just that line). Review now runs one.
 - Before asking you for help, Atlas tries other ways (the ask gate, section 63); every time it does ask, what it tried is
   logged (Journal tab, "Before asking you for help").
 - Doing nothing is still the usual beat. Daily cap: Atlas works on its own at most 60 minutes a day in total (heartbeat
   beats, work sessions it started, project and experiment steps). Past the cap the heartbeat waits until tomorrow. The
   nightly fresh chat doesn't count. Every approval rule still applies.
Journal tab, "Atlas's own work": today's minutes, the project and its log, self-reviews, predictions, experiments, help log.
Settings: atlas-settings.json, "mind" (dailyMinutes, projectEveryHours, experimentEveryHours, reviewEveryDays).
Test: bash ../atlas-dev-tests/sandbox.sh mind_run.sh

81. ATLAS POWER SWITCH (HEALTHY / OFFLINE)
A switch that turns Atlas itself on and off, next to Restart: phone Settings ("Atlas", just above Restart Atlas) and the
top of the PC's Health panel (with a Restart button beside it).
 - On: the label reads HEALTHY (green).
 - Off: the label reads OFFLINE (red). Atlas stops answering chat, glasses and incoming calls, any reply or work session
   in progress stops, the heartbeat, journal, nightly fresh chat, morning summary, weather pings, notification sorting
   and task queue all wait, and the models and the voice are unloaded so the GPU is free. Reminders you set still fire.
 - The page itself stays up, so you can switch Atlas back on from the phone or the PC. It stays off across restarts
   until you switch it on. Switching off asks first, and asks again if a call, a reply or a work session is running.
 - The Autonomy switch is separate: it only stops what Atlas does on its own; this one stops Atlas entirely.
Test: bash ../atlas-dev-tests/sandbox.sh power_run.sh

82. ATLAS ON THE META RAY-BAN DISPLAY (GLASSES HUD) - ATLAS SIDE
The Atlas side of the glasses HUD. The Android app that puts it on the glasses (Meta's Wearables Device Access Toolkit)
comes next; until then these addresses can be tried with the key. They use the same glasses key as Visor (phone Settings,
Glasses, Make key) and work over Tailscale only.
 - GET /hud/feed: one snapshot with the clock, weather, a briefing, notifications and Atlas's health.
 - GET /hud/frame.svg?tab=dashboard|health&design=core|frame|arc|glance&sel=N: the screen itself, 600 x 600, exactly what
   the glasses show. Black is see-through on the glasses, so only the orange and white parts are seen. sel highlights
   the Nth notification. The control center can look at it too: /api/hud/frame.svg (no key needed on the PC).
 - GET /hud/events: a stream that says when the HUD changed, so the app only redraws then.
 - POST /hud/answer {ping, choice}: approve or decline (or answer) from the glasses. Logged in the activity log.
 - Dashboard tab: the time, weather, the briefing and notifications. Health tab: status (HEALTHY / RESTING / NO MODEL /
   OFFLINE), the current task (and the heartbeat step), the countdown to the next heartbeat, autonomy minutes used today.
 - Notifications, in this order: approvals and questions waiting on you, events in the next two hours and reminders
   due within the hour, overdue to-dos, unread email, Atlas's own heads-ups from the last six hours, then later events
   and to-dos due today. Email shows the sender's name, not the address.
 - Calendar, to-dos and email come from the same snapshots the heartbeat reads. While the glasses are watching, they are
   refreshed at most every heartbeat.feedsEveryMinutes (default 15), read-only, and count toward the daily limit for
   calls Atlas makes on its own.
 - The briefing: one or two sentences about right now. Code writes it from the facts straight away; when Atlas is idle
   and the glasses are watching, Atlas rewrites it in its own words (at most every hud.briefingMinutes, and only from
   those facts). If the facts change, the code version shows until Atlas rewrites it, so it is never out of date.
 - Settings (atlas-settings.json, hud): on, design, allowAnswers (false = the glasses can only look), briefingMinutes,
   briefingMaxAgeMinutes, briefingChars, maxNotes, watchMinutes.
Test: bash ../atlas-dev-tests/sandbox.sh hud_run.sh

83. ATLAS'S BRAIN (THE MEMORY TAB)
The Memory tab is now Atlas's brain: memories Atlas writes itself, in its own words and from its own point of view, and
the connections it makes between them. Each dot is a memory (a "neuron"), each line a connection, with Atlas's reason.
 - The view: a 3D constellation that turns slowly. Drag to turn it, scroll or pinch to zoom. Brighter dots are stronger
   memories, thicker lines stronger connections; dots further back are smaller and dimmer. Colour shows the kind:
   white = fact, orange = feeling, amber = lesson, hollow ring = question, glowing white = about Atlas itself.
 - Tap (or hover on the PC) a memory to read it: its kind, area, strength, age and its strongest connections.
   Tapping also shows the memory being recalled: a signal runs out along its connections.
 - That's wrong: say what's wrong and Atlas rewrites the memory. Delete (tap twice) removes it. Only Atlas adds
   memories and connections; you can't add them by hand.
 - Growth: after the same conversations, tasks and work sessions the journal reflects on (the next time Atlas is idle,
   so it never slows a reply), Atlas looks at what happened and the memories it brings to mind, then adds at most brain.maxNewPerGrowth new memories (often none), links them,
   and strengthens the ones that mattered. A memory that says almost the same as one it has strengthens that one
   instead. Growth follows the journal: with the journal or autonomy switched off, the brain doesn't grow.
 - Recall: when you write, your last two messages light up the memories that share their words, and the activation
   spreads along connections (weaker each hop). Those come first in what Atlas sees, then its strongest memories, up to
   brain.promptChars. Recalled memories, and connections between memories recalled together, get a little stronger.
   While the Memory tab is open you see each recall as signals running through the brain.
 - Time: each night, memories and connections Atlas hasn't used fade a little (half-life brain.halfLifeDays, never
   below brain.floor); weak connections over two weeks old are let go; then Atlas looks for new connections among its
   newest memories. Memories are never deleted by time.
 - Your old memories: the first time Atlas is idle, it rewrites every fact in the "Atlas Memory" note as a memory in its
   own words and links them. The note is kept as a backup and isn't changed. From then on the brain replaces the note
   in what Atlas reads. "Remember that..." still writes to the note too, and the new memory appears in the brain at once
   (in your words, until Atlas rewords it when idle); forget and update_memory change the brain as well.
 - Never kept: anything that looks like a password, code, or card or account number, and the name Auren.
 - Settings (atlas-settings.json, brain): on (false = no growth, and Atlas reads the note again), maxNewPerGrowth,
   maxLinksPerNeuron, recallShown, promptChars, halfLifeDays, linkHalfLifeDays, floor, pruneBelow, maxNeurons.
 - Saved in data/brain.json. Changes are in the activity log. /api/brain (GET; POST {action: delete|correct|upkeep}).
Test: bash ../atlas-dev-tests/sandbox.sh brain_run.sh

84. NO STAGE DIRECTIONS IN REPLIES
Atlas no longer writes things like "(Smiling widely)", "(Eyes bright)" or "*nods*". Its core already shows how it feels,
and the prompt now says so (the emotional display is "your glowing core", not "a face") and asks for no descriptions of
expression or body language.
 - If one still slips through, it is taken out before the reply is shown, spoken or replayed to Atlas as past chat
   (asides.js). Only short asides (six words or fewer) about expression or body language go, such as smiling, beaming,
   laughing, nodding, sighing, eyes, face or "warmly". Ordinary brackets like "(due today)" and *emphasis* stay.
 - While a reply is still appearing, a half-written aside is hidden so it never flashes on screen.
 - Old replies in the chat keep their text as it was; only what Atlas sees of them is cleaned.
Test: bash ../atlas-dev-tests/sandbox.sh asides_run.sh

85. HOME: THE SPEAKER, LEAVE-BY ALERTS, SPOTIFY AND HOME ASSISTANT
Control center: Services, Home.
 - The speaker. Atlas can talk on a speaker at home that you can cast to (Chromecast built in, which Google Assistant
   speakers have), over your Wi-Fi, in its own voice. Press Find speakers, pick yours, press Test. Atlas says on its own:
   leave-by alerts, the morning summary and reminders (each can be switched off), never during quiet hours (default
   10 pm to 7 am). Ask in chat ("say dinner's ready on the speaker") and it speaks any time.
   If the speaker is playing something else (like Spotify), Atlas stays quiet there unless "Talk over music" is on; the
   phone still gets everything. Announcement volume (1-100) is used for the clip and put back afterwards; 0 leaves it.
   How it works: Atlas makes the clip, serves it once on your home network (port 3009, only /clip/<random>.wav, gone
   after it is played or after two minutes) and tells the speaker to play it. The main Atlas server stays on this PC.
   If Test says the speaker couldn't reach this PC: allow Node.js through Windows Firewall on private networks.
   "Hey Google" can't be replaced: Google ended custom voice apps for Assistant in 2023, so talk to Atlas with
   "Hey Atlas" or the app; the answers can still come out of the speaker.
 - Leave-by alerts. For calendar events with a place in the next four hours, Atlas looks up the drive time with traffic
   (Google Maps, read-only) from your home address (blank: the weather place) and adds the extra minutes. A heads-up
   comes ten minutes before you need to leave, then "time to leave" (or "you should have left" if it's already late),
   in the chat, on the phone, on the glasses and on the speaker. Online meetings (links, Zoom, Meet, Teams, "online")
   are skipped. Drive times are looked up again as the event gets closer, at most 40 times a day, and count toward
   the limit for calls Atlas makes on its own. Ask "when should I leave?" any time. Needs Google Calendar and Google
   Maps connected in Connections.
 - Spotify. Connect it in Connections (Premium is needed to start music). Playing, pausing, skipping, volume and
   moving music to another device just happen; removing songs from a playlist still asks first. Music on the speaker
   works when Spotify can see it (if it's missing, start Spotify on it once from your phone).
 - Home Assistant. Once it's running (see below), Atlas can read your home (home_status) and switch things
   (home_control). Lights, switches, fans, media players, scenes and scripts just happen; locks, alarms, garage doors
   and covers wait for your Approve tap.
   Setting it up: install Home Assistant (Home Assistant Green, or a Raspberry Pi 4/5 with Home Assistant OS from
   home-assistant.io/installation), finish onboarding at http://homeassistant.local:8123, let it find your devices,
   then in your profile (bottom left) under Security make a long-lived access token. Put both in config.json:
     "homeAssistantUrl": "http://homeassistant.local:8123", "homeAssistantToken": "the token"
   and restart Atlas. The Home panel says when it's connected.
 - Settings (atlas-settings.json): speaker (on, device, host, volume, announce, quietStart, quietEnd, interruptMusic,
   clipPort, lanHost), leaveBy (on, home, bufferMinutes, leadMinutes, lookaheadHours, checkMinutes, maxRoutesPerDay),
   homeAssistant (on, easy), tiers.toolkitYellow (per-service harmless words, Spotify's playback controls).
Test: bash ../atlas-dev-tests/sandbox.sh home_run.sh

87. ATLAS HUB: ATLAS'S OWN CONNECTIONS (TODOIST, GMAIL, CALENDAR, MAPS, GITHUB)
Atlas's own connectors, replacing Composio one service at a time (plan and decisions: HUB_PLAN.md in the repo root).
Tailscale stays for the phone. What changes for each service you switch:
 - No Composio call limit. Composio's daily caps (limits.dailyCalls, dailyAutoCalls) no longer apply to it. There is one
   big runaway guard instead (limits.hubDailyCalls, default 5000 a day), and the per-tick and per-session limits still
   stop a stuck loop.
 - It goes straight from this PC to the service, with no company in the middle. Node's TLS uses the post-quantum hybrid
   key exchange X25519MLKEM768 with Google and Todoist (checked 2026-12-16). Connections shows what each connection
   used. hub.requirePQ: true in atlas-settings.json offers ONLY that, so a server that can't do it fails before
   anything is sent.
 - Approvals are unchanged and enforced in code. Every call still goes through the gateway's tiers. A Hub connector
   also declares each action's tier, and that can only make it stricter (not even tier-overrides.json lowers a
   connector's RED).
   On the Hub: sending or replying to email, changing, moving or deleting calendar events, inviting people, deleting
   tasks and trashing mail all need your approval. The approval shows exactly what will be sent: for email the
   recipients, the subject and the whole body (at most 4000 characters, so it always fits). A call that couldn't run as
   shown (a bad address, a line break hidden in a subject, a bad date) is refused BEFORE you are asked.
 - Email text is other people's content. Hidden parts of HTML mail (display:none, zero-size or hidden text) and invisible
   characters are removed before Atlas reads it, and the usual rule still applies: after reading mail, changes need
   approval.
 - Sign-ins are encrypted with Windows DPAPI for your Windows user, in %LOCALAPPDATA%\AtlasHub\secrets (not in the Atlas
   folder, not in config.json). They are never shown again, logged or sent anywhere but the service itself.
Setup (Connections tab on the PC, Atlas Hub section; it isn't shown on the phone):
 1. Todoist: paste your API token (Todoist: Settings > Integrations > Developer), then press "Use Atlas Hub".
 2. Google (Gmail, Calendar, Maps) needs a Google Cloud project first (made by whoever owns the Google Cloud account;
    Google's terms decide who may):
    a. console.cloud.google.com: make a project. Under "APIs & Services > Library" enable the Gmail API, the Google
       Calendar API and the Routes API.
    b. "Google Auth Platform" (OAuth consent screen): User type External, app name "Atlas", your email as the
       support/developer email. Data access (scopes): gmail.modify, calendar.events and calendar.calendarlist.readonly.
       Audience: add your Gmail address as a test user, then "Publish app" (In production).
       In "Testing" Google makes you sign in again every 7 days; in production (unverified) it doesn't. Google shows
       an "unverified app" warning the first time: Advanced > Go to Atlas. That's expected for a personal app; Google's
       own review is only needed for apps other people use.
    c. Clients > Create client > "Desktop app". Copy the client ID and secret into Connections and Save.
    d. In Connections press "Sign in with Google" for Gmail, then for Calendar. Each asks only for its own access. Then
       press "Use Atlas Hub" on each.
    e. Maps: Credentials > Create credentials > API key. Restrict it to the Routes API, paste it into Connections, then
       "Use Atlas Hub". Routes needs billing turned on in the project; its free monthly allowance covers leave-by
       alerts (at most 40 routes a day).
 3. GitHub: make a fine-grained token (GitHub: Settings > Developer settings > Personal access tokens > Fine-grained):
    only the repositories Atlas should see. Permissions: Contents read-only, Metadata read-only, Pull requests
    read-only, and Issues read and write (only if Atlas may open issues and comments for you, always with your approval).
    Paste it into Connections, then press "Use Atlas Hub".
    Atlas can read repositories, issues, pull requests, commits and files. Opening, commenting on, closing or editing an
    issue always needs your approval. It has NO way to change code (files, commits, branches or merges).
    Note: GitHub's servers don't do post-quantum encryption yet (2026-12-16), so GitHub uses the classic X25519 key
    exchange. hub.requirePQ: true would block GitHub.
 4. Check: ask Atlas "what's due today" and "any new email?". The call log (Autonomy tab) shows via "hub".
 - Switching back: "Use Composio" puts a service back on Composio at once. Nothing is deleted.
 - Sign out: forgets the sign-in here. For Google it also asks Google to cancel it, which may sign the other Google
   service out too (same client). Just sign that one in again.
 - Sign-ins that stop working (a changed password, a revoked token) show as Expired in Connections, with Reconnect.
 - How to add a connector: hub/CONNECTORS.md.
Tests: bash ../atlas-dev-tests/sandbox.sh hub_run.sh (LIVE_PQ=1 also checks the real handshake), hub_srv_run.sh.

88. ATLAS HUB TOKENS FROM THE PHONE
------------------------------------
You can connect Todoist and GitHub to Atlas Hub from the phone app, without the PC.
 1. Copy the token on your phone:
    - Todoist: open app.todoist.com in Chrome, turn on Desktop site (the ⋮ menu), log in, then Settings > Integrations >
      Developer > Copy API token. (The Todoist app itself doesn't show the token.)
    - GitHub: Settings > Developer settings > Personal access tokens > Fine-grained (permissions: see section 87).
 2. In the Atlas phone app: Settings (the gear) > Atlas Hub tokens. Paste it into the box and press Save token.
 3. Press "Use Atlas Hub". "Use Composio" switches it back.
What it can't do, on purpose:
 - Only Todoist and GitHub. Google (Gmail, Calendar, Maps) is still set up on the PC: Google sends you back to the PC's
   own address after sign-in, and the Google client settings stay PC-only.
 - A saved token is never shown again, not on the phone and not on the PC. To change it, paste a new one.
 - Only your paired phone can use it. Other web pages can't use your phone's session to paste a token.
The token goes over Tailscale to the PC and is stored there encrypted, like a token pasted on the PC. The Autonomy
tab's activity list notes which phone saved it, without the token.

89. GOOGLE SIGN-IN FROM THE PHONE
----------------------------------
Gmail, Calendar and Maps can be set up from the phone too: Settings (the gear) > Atlas Hub.
 1. Google client: paste the Client ID and Client secret of your Desktop app client (Google Cloud > Google Auth
    Platform > Clients) and press Save.
 2. Google Maps: paste the API key (restricted to the Routes API), press Save API key, then Use Atlas Hub.
 3. Gmail: press Sign in with Google, then:
    - "1. Open Google sign-in": pick your account, tap Continue on "Google hasn't verified this app", tick every box.
    - The last page won't load ("This site can't be reached"). That's expected: Google sends you to the PC's own
      address (http://127.0.0.1...), which only exists on the PC. Copy that page's whole address from the address bar.
    - Back in Atlas, paste it into the box and press "3. Finish sign-in" (within 10 minutes).
    - Press Use Atlas Hub.
 4. Do the same for Calendar.
Why it's safe: the code in that address works once, expires in minutes, and is useless without a secret that never
leaves the PC. Atlas only accepts an address for a sign-in it started itself.
If the app is in Google's "Testing" mode, Google signs Atlas out every 7 days: Connections and the phone show
"Signed out; sign in again", and you repeat step 3 (and 4).
Signing a service out stays on the PC (Connections > Atlas Hub > Sign out).

90. TOLD WHEN A SERVICE SIGNS ATLAS OUT
----------------------------------------
When a service connected through Atlas Hub stops accepting Atlas's sign-in, Atlas tells you once: a phone notification
and a line in the chat, saying what to do. For example:
 - Google signs Atlas out of Gmail or Calendar every 7 days while your Google project is in "Testing". Sign in again:
   phone Settings > Atlas Hub > Gmail (or Calendar) > Sign in with Google.
 - A Todoist or GitHub token expired or was reset: paste a new one in Settings > Atlas Hub.
You're told once per sign-out, also across restarts. It's reset when the service works again or a new key is pasted.
The Autonomy tab's activity list keeps a copy.

91. COMPOSIO BACKUP SWITCH
--------------------------
Composio stays set up as a backup for Atlas Hub. One switch sends every service through Composio at once:
phone Settings > Atlas Hub > Composio backup > Switch all to Composio (or Connections > Atlas Hub on the PC).
 - While it's on, everything runs through Composio, and Composio's call limits apply again.
 - "Back to my choices" turns it off. Each service goes back to what it used before (Atlas Hub or Composio), with no
   signing in again.
 - While it's on, the per-service switches are locked, so the choices you come back to stay the same.
 - It survives restarts. The Autonomy tab's activity list notes who switched it and from where.
Use it if Atlas Hub has trouble (for example, Google signed Atlas out and you can't sign in again right now).
Composio must still be connected for each service, so don't disconnect them there.

92. GLASSES WEB APP: PAIRING AND THE LIVE FEED (ATLAS SIDE)
-----------------------------------------------------------
Atlas's HUD is moving to a Meta web app on the glasses (plan: GLASSES_PLAN.md). This part is the Atlas side. The HUD
page itself comes next, and the public address is switched on only with your OK.
 - Pairing: the web app on the glasses shows a 6-digit code. Type it on your phone: Settings > Glasses web app > Pair.
   The glasses then get their own long key, kept in the glasses' browser and never in the web app's address. Codes
   last 5 minutes and work once.
 - Pairing again replaces the old key at once. Unpair stops it.
 - The glasses get the same HUD data as now (full titles), plus Atlas's questions and approvals.
 - Answering from the glasses works for everything. Anything that reaches other people or code (sending email,
   calls, adding a tool) needs a second tap to confirm. Saying no never does. The Autonomy tab's activity list says
   what was answered on the glasses.
 - Only the address /glasses-app/ is meant to be public. Without the key it gives only the empty page and pairing.
   The rest of Atlas stays on Tailscale.
 - Settings: hud.webApp false turns the web app off, and hud.allowAnswers false turns answering from the glasses off.

93. GLASSES WEB APP: THE HUD PAGES
---------------------------------
The glasses web app now shows Atlas's HUD, built from the design you reviewed on the glasses. It plays the boot
animation, then opens on the Dashboard. New glasses show a pairing code first (see 92).
 - Pages, left to right: Core (Atlas's core with its feeling or what it's doing), Dashboard (clock, weather,
   briefing, notifications), Today (today's and tomorrow's events, with places and leave-by times), Questions,
   Home, Now playing and Health (status, next beat, autonomy time, connections, model).
 - Moving: left/right move inside a page first and change page from the outermost item. Up/down move up and down.
   Tap opens or acts. In an open item, left/right goes back.
 - Live: the page updates itself when Atlas's HUD changes, and a toast shows anything new. When Atlas can't be
   reached, OFFLINE shows at the top and the last data stays.
 - Home: up to 6 lights, switches, thermostats, locks, garage doors and speakers from Home Assistant (or the ones
   you list in hud.homeDevices). A tap switches a light or switch at once. Locks, garage doors and alarms need a
   second tap. Thermostats and sensors are shown only; ask Atlas to change them. Only the devices on the page can be
   switched from the glasses.
 - Now playing: Spotify's song, artist and speaker, with previous, play/pause, next and volume. Atlas reads Spotify
   only while this page is open, at most every 10 seconds, so it doesn't use up the call limits.
 - Every tap on Home and Now playing is written to the Autonomy tab's activity list.
 - Settings: hud.allowControls false turns Home and music taps off on the glasses.

94. SPOTIFY ON ATLAS HUB
------------------------
Spotify now connects through Atlas Hub (Composio can't sign in to Spotify by itself). Atlas can see what's playing and
play, pause, skip, change the volume, search and queue songs. The glasses' Now playing page uses it.
 - Setup, once: make a free app at developer.spotify.com (Dashboard > Create app, tick Web API) with the Redirect URI
   exactly http://127.0.0.1:3000/api/hub/oauth/spotify. If someone else owns the app, add your Spotify account under
   its User Management.
 - Then, on the phone: Settings > Atlas Hub > Spotify. Paste the Client ID and tap Save. Tap Sign in with Spotify, log
   in and tap Agree. The last page won't load: copy its address, paste it and tap Finish. Then tap Use Atlas Hub.
   (On the PC: Connections > Atlas Hub > Spotify does the same, and the last page loads by itself.)
 - Only the Client ID is needed: no secret. Atlas asks only to read what's playing and control playback; it can't see
   your library, playlists or account.
 - Playing, pausing, skipping and volume need Spotify Premium, and Spotify must be open on some device (phone,
   computer or speaker). Atlas says so plainly when one is missing.
 - Sign out in Connections. To cancel it at Spotify too, remove the app at spotify.com/account/apps.

95. ASK ATLAS FROM THE GLASSES
-----------------------------
On the glasses app's Core page, tap to ask Atlas something. A text field opens and Meta's own dictation starts (tap
again if it doesn't). Say your question. When the dictation finishes, the question goes to Atlas. Atlas's answer shows
on the glasses and is read out through the glasses speaker. Swipe sideways to close it.
 - The question and answer appear in the chat like any other, marked as from the glasses. Atlas still asks before
   anything involving code or other people, and those approvals still need the second tap.
 - If the answer takes longer than a minute, it goes to your phone instead.
 - There is no hands-free "Hey Atlas" on the glasses: Meta only lets web apps use the glasses microphone with an
   ID-verified developer account. Dictation is Meta's own feature, so it works without one.
 - Settings (atlas-settings.json, hud): allowAsk (false turns asking off), speakAnswers (false: show the answer only),
   askWaitSeconds (default 60).

96. ATLAS'S OWN VOICE ON THE GLASSES
------------------------------------
Answers you ask for on the glasses (section 95) are now read in Atlas's own voice, the same one the phone uses
(ElevenLabs if it's set up, otherwise the voice on your PC), instead of the glasses' built-in voice.
 - The answer is spoken a sentence or two at a time, so it starts quickly.
 - If Atlas's voice isn't available (for example the voice on the PC isn't running), the glasses' own voice reads the
   answer instead, so you always hear it.
 - Only the last answer can be spoken this way: the glasses can't be used to make Atlas's voice say anything else.
 - ElevenLabs counts these characters like any other speech.
 - Settings (atlas-settings.json, hud): atlasVoice false goes back to the glasses' voice; speakAnswers false is silent.

97. THE OLD GLASSES APP IS GONE
-------------------------------
The glasses web app (sections 92-96) replaced the Android glasses app, so Atlas's side of that app has been removed:
the /hud addresses (feed, frames, events, answers) and the 600x600 frame pictures behind them (section 82), and the
HUD previews at /api/hud. Nothing you use changes: the glasses web app shows the same feed with its own key, and Visor
keeps working with the glasses key from Settings, Glasses.
 - The glasses Dashboard now lists up to 30 notifications (it scrolls), instead of 8.
 - The "design" choice in atlas-settings.json (hud.design) did nothing for the web app and is gone; an old value there
   is simply ignored.

98. THE SANDBOX TAB
-------------------
A new tab next to Core, Mission, Memory and Board, on the PC and the phone. It is a wall of boxes. Atlas fills it when
you ask it to pull something up, like "Hey Atlas, pull up everything we have on my college applications".
 - Your screen switches to the Sandbox on the device you asked from (only that one), and boxes appear one by one while
   Atlas searches: emails, to-dos, calendar events, its memories, past days' chats, your notes and pages it built
   before, all about that topic.
 - Then Atlas reads what it found. It removes the boxes that turned out to be about something else, and adds a summary
   (where things stand, what's next, what seems missing) and one number or date at a glance. If a page would help (a
   timeline, a checklist, a comparison), it builds one for the board, or puts a page it made before back on it.
 - Each topic is saved as its own board. Pick a board from the list to reopen it. Refresh searches again (the page
   built for the board stays). Rename and Delete do what they say, and the x on a box removes that box.
 - You can also type a topic into "Pull up..." at the top of the tab.
 - Code Atlas runs (in its locked Docker box, as before) shows up as live boxes: the command, the output and pass or
   fail. They go on the board you have open, or on a board called "Code runs".
 - Ask Atlas to make a page and say it's for the board ("add a page with the essay prompts to the board"), and the
   page goes on the open board too.
 - Boxes only show things; nothing on a box acts by itself. Atlas only reads your mail, calendar and to-dos for this.
   Once it has read your email, it can't take actions in that same reply. Pages stay in the same locked box as in chat
   (no internet, no access to Atlas or your PC). Boards stay on your PC (data/sandbox) and are never on the public
   address.
 - Settings (atlas-settings.json, sandbox): on, switchScreen (false: never switch your screen), buildPages, codeBoxes,
   perSource (most boxes from one place, default 6), maxBoards (40), maxBoxes (60 per board), and the searches used
   for mail, todos and events.

99. DIRECT CONTROLS (EASIER TOOLS FOR ATLAS)
--------------------------------------------
Atlas runs on a small local model, and the old way to reach your services took three steps: search for a tool, read
its exact name and inputs, then call it with those inputs. Atlas often fumbled that, and said it "couldn't reach" a
service that was connected. Now each everyday service has a few plain tools that Atlas calls in one step:
 - Calendar: calendar_find, calendar_add, calendar_change, calendar_delete.
 - To-dos (Todoist): todo_find, todo_add, todo_done, todo_change, todo_delete.
 - Email (Gmail): email_find, email_read, email_draft, email_send.
 - Music (Spotify): music_now, music_control (play, pause, next, previous, volume), music_play ("play some jazz").
 - Travel time (Google Maps): travel_time, with live traffic. It starts from your home address (leaveBy.home, else
   the weather place) unless you say where from.
 - GitHub: github_find (your repositories, and the issues in one) and github_issue (open an issue or comment).
Atlas can say dates and times in plain words ("friday 3pm", "tomorrow morning", "next week") and name things by their
words ("move the dentist to 4", "check off call mom", "what does Sam's email say?"). The code works out the exact
dates, finds the event, task or email, and gives Atlas back plain lines to answer from.
 - Nothing about permissions changed. Changes to your own calendar and to-dos happen and are shown on the reply.
   Sending email, deleting, and opening GitHub issues or comments (which other people can see) still ask for your
   approval first. email_draft only saves a draft.
 - If Atlas wants to email someone by name and no email from them is found, it says so and asks you for the address.
 - Anything the plain tools can't do still goes the old way (find_tools, then run_tool), and both the Hub and the
   Composio backup work with them.
 - The leaked "thought" text gemma sometimes starts a reply with is never shown now; Atlas is asked again instead.
 - Settings (atlas-settings.json, chat): direct (true; false = the old way only). Restart Atlas after changing it.

100. ATLAS ON QWEN 4
-------------------
Atlas is now set up for Qwen 4 (qwen4:35b-a3b-q4_K_M) instead of Gemma 4. To switch: Models panel, "Use for chat" on
qwen4:35b-a3b-q4_K_M. Building pages, code and CAD uses it by itself unless you picked a Builds model before.
Gemma still works; switch back the same way.
 - Size: about 36 GB, so on a 24 GB card part of it runs on the processor. It writes slower than gemma4:26b, which fits
   the card whole.
 - With Qwen's standard settings Atlas sometimes said something was done without doing it. So its chat replies run
   at a lower temperature (0.6) and with light thinking. Other models keep their own settings.
 - Atlas's checks now also catch "Done, saved to memory" and "I removed that from memory" when nothing happened, and a
   short follow-up ("And today?") to a calendar, to-do or email answer has to look again. This helps every model.
 - Downloading a model keeps the capitals in its name (it used to turn q4_K_M into q4_k_m).

101. "ASK ARTISAN WHEN, THEN REMIND ME" (2026-12-30)
----------------------------------------------------
"Ask Artisan when Theo's birthday is, then remind me at 9 that morning to call Theo." A reply that read something from outside
still changes nothing by itself. New: Atlas's code now writes the exact offer (day, time and what for), and a plain "yes" sets
exactly that, once. Before, about 1 in 5 of these went wrong. It works the same after a web page or an email.
"The day before", two reminders at once, or "yes, but at 10" are still worked out by the model.

102. THE TRUST PROTOCOL (2026-12-30)
------------------------------------
Atlas and Artisan now follow the same trust rules, each with a record of their own. Trust in one never counts for the other.
Autonomy tab, "Trust":
 - Each kind of action has a level: asks first, or does it and then tells you. Atlas starts with "does it, then tells you" for
   changes you ask for (events, to-dos, email tidying, music, home) and "asks first" for changes that are his own idea.
 - Sending, deleting, calling, booking, anything that involves other people and anything he doesn't recognize always ask.
 - Cards have three buttons. Approve does it. Not now does nothing and changes nothing. Wrong does nothing and counts as a mistake.
 - After 10 approvals in a row, over at least 3 days, one card asks if he may do that kind without asking. Only your yes raises it.
 - A mistake takes one level away at once: "That was wrong" under a reply or in the Autonomy tab, Wrong on a card, or a Bad rating.
   After that it takes 20 in a row. It does not undo what was done.
 - If you correct him in words, a card asks whether that counts as a mistake. If he says he did something that didn't happen, his
   run of approvals starts over.
 - After he read text that other people wrote (email, web pages, shared to-dos, events that aren't clearly yours) he never makes a
   change by himself, but he can make a card for it. The same goes for anything Artisan asks for.
 - Off switch on: every change asks. A damaged trust file: everything asks.
 - Levels can be changed or reset on the PC only. The record is data/trust.json; data/trust-acts.json lists what he did lately.
The old switch "Trust reliable skills" is gone.

103. THE ATLAS COPILOT (2026-12-30)
-----------------------------------
Atlas can look at your screen, list the steps he would take, and do them with his own orange pointer once you say yes.
It is OFF until you press "Switch the Copilot on" in the new Copilot tab (on the PC only).

How it works
 - Ask in the Copilot tab, or in chat ("look at my screen", "fix the spelling in this document").
 - He shows numbered steps with the exact words he will type. Approve, change the steps, or Not now. One yes covers the list.
 - A step that would send, buy, delete, post or install asks again when he gets there. So does anything that needs your real
   mouse or keyboard, and any text he looked up before it goes into a document.
 - Stop: the button, or ctrl+alt+F1. Look at the window in front: ctrl+alt+F11. Ask him something: ctrl+alt+F10 (section 105). He pauses while you use the same window.
 - Undo in the Copilot tab, where it is possible (document changes, text typed into a program).
 - He looks when you ask, during a job you approved, and while watching is on (section 104). Pictures are read by the model on this PC and never saved.

What he can work in
 - The web: his own Chrome window, with its own sign-ins. He searches, reads up to five pages and names his sources. Sign in there
   yourself ("Open his browser"); he never types passwords.
 - Google Docs: he changes the document through Google, so you see it change on screen. Set it up once:
   1. console.cloud.google.com, your Atlas project (section 87), "APIs & Services > Library": enable the Google Docs API.
   2. Connections > Atlas Hub > Google Docs > Sign in with Google.
   This lets Atlas read and change all your Google documents, but every change needs your yes.
 - Other programs on this PC: buttons, menus and fields that have names. Programs that draw their own surface (Illustrator's canvas)
   mostly don't, and he says so.
 - Microsoft Word: Word isn't installed on this PC, so there is no special support for it yet.
 - Your Android phone: open Atlas on the phone, Copilot tab, download the Atlas Copilot app and install it. In the app, enter Atlas's
   address, press Pair, and type the code it shows into the Copilot tab on the PC. Then switch the app on under Accessibility. If
   Android says the setting is restricted: Settings > Apps > Atlas Copilot > three dots > Allow restricted settings.
   A red "Stop Atlas" button shows while he works. Switch the app off when you don't need it.

Never, whatever the plan says
 - Password and card fields, banks and payment sites, password managers, terminals, Windows and Android settings, windows running as
   administrator, Atlas's own pages, and addresses inside your home network.
 - Text on a page or in a document can't add a step. The list you approved is the list he follows.

Settings (atlas-settings.json, desk): stopKey, lookKey, askKey, maxSteps (12), maxMinutes (20), pauseMs (500), searchUrl.
Building the phone app again: node phone-copilot/build.js (needs the Android SDK and Java). The key that signs it is made in
%LOCALAPPDATA%\AtlasDesk; keep it, or the phone will want the app removed before an update.

Tested: a made-up window with the real model, made-up web pages in real Chrome, a pretend Google Docs, and the phone app on an Android
emulator. NOT tested: your real Google documents, real websites and search pages, your own phone, Word in the browser, Illustrator.

104. ATLAS WATCHES ALONG (2026-12-30)
-------------------------------------
Switching the Copilot on now also lets Atlas watch while you work, and suggest something when he sees he can help.
 - A small card at the bottom right of your screen says "Atlas is watching", with Stop. Stopped, it says so and has Start. Drag it
   anywhere; it stays there. The Copilot tab has the same switch. The phone can stop it, not start it.
 - A suggestion pops up in its own card above it, with the exact steps, Approve and Deny. Approve does those steps; Deny does nothing.
   The cards never take your keyboard, and a click in the first second after one appears doesn't count. No answer in 3 minutes: it goes away.
 - Questions during a job ("Really press Send?") show there too. While he works, Stop on the small card stops the job.
 - "Live" means: he looks at the window in front when it has changed and you pause for a moment, at most every 12 seconds. It isn't video.
   He pauses while you are away, while he answers you, and while he works.
 - Never looked at while watching: everything section 103 lists as off limits, pages with a password field, private browser windows, and
   browser windows whose address he can't read. The card then says he isn't looking.
 - Nothing he sees is saved or logged, only the suggestions he made. It all stays on this PC.
 - By himself he suggests only correcting or adding text and researching a question. Never sending, buying, deleting, opening an address
   from the screen, or replacing a whole text. After a suggestion he is quiet for 90 seconds, after two denials in a row for 10 minutes,
   and he doesn't repeat himself within a day.
 - New step for all plans: change only certain words in a program's text field and leave the rest. He now reads long texts in full first,
   and can't replace a text he hasn't read to its end.
Settings (atlas-settings.json, desk): watchSeconds, watchPauseMs, suggestSeconds, deniedMinutes.
Tested with made-up windows and the real model. NOT tested: whole days of real work, how often he interrupts, games and full-screen
programs, several screens, and whether every browser's private windows are recognized (Edge says InPrivate in its title; Chrome doesn't always).

105. ASK ATLAS FROM ANYWHERE, AND NEW SHORTCUT KEYS (2026-12-30)
----------------------------------------------------------------
While the Copilot is on, these keys work in every program:
   ctrl+alt+F10   Ask Atlas: a card to type what he should do
   ctrl+alt+F11   look at the window in front; what he sees shows in a card, and in the chat
   ctrl+alt+F1    stop: his answer, the job, or the watching, whichever is going on. A card says what was stopped
 - The old keys (ctrl+alt+x and ctrl+alt+l) are used by Illustrator and other programs, so they are gone. The new ones were free in
   Windows on this PC and aren't in the standard shortcut lists of Illustrator, VS Code, Blender and Android Studio.
 - In the card: Enter sends, Shift+Enter makes a new line, Esc closes and keeps what you typed. It takes the keyboard, because you
   called it, and gives it back to the program you were in.
 - What you type is an ordinary chat message, so he can use all his tools, and it is in the chat afterwards. He is told which program
   was in front, so "this" means that window. Its title is not passed on.
 - The answer shows in a card at the bottom right, with Ask more and Close; it goes away after 5 minutes. A job on the screen comes back
   as a plan with Approve and Not now. Other things that need your yes show there too. While he works on it, the small card has Stop.
Change the keys in atlas-settings.json, desk: askKey, lookKey, stopKey (ctrl, alt, shift plus a letter, digit or F1 to F12), then switch
the Copilot off and on. If another program holds a key, the Copilot tab says so for the stop key.
NOT tested: other programs' own shortcuts beyond the ones named above, and full-screen games.

106. OPENING PROGRAMS, AND "ATLAS, CLIP THAT." (2026-12-30)
-----------------------------------------------------------
Both work in chat, by voice, from the phone and in the Ask Atlas card. The Copilot doesn't have to be on.
Programs
 - "Open Fusion 360", "fire up Blender and Spotify". He finds it in your Start menu; of two versions he takes the newest, unless you
   name one ("Illustrator 2026"). He starts it at once, without an approval card, and doesn't check that it finished loading.
 - Not opened: terminals, Windows settings, installers, password managers and the like (the list in section 103).
"Atlas, clip that."
 - Takes a full-size picture of the screen you are using, with a shutter sound and a small "Clipped." note. "Clip this", "take a
   screenshot" and "screenshot" work too. No model is needed, so it is quick, and it works while he is answering something else.
 - By voice, turn on "Hey Atlas" (section 27). For this one phrase you can leave out the "Hey". Atlas's page must be open to hear you.
 - The picture is saved in the folder "Atlas Clips" in your user folder (C:\Users\<you>\Atlas Clips), put on the clipboard (replacing what
   was there), and shown small in the chat. Not in Pictures, because OneDrive may copy that folder to the internet.
 - He never takes one by himself. A model on this PC only looks at your clips when you ask him for pictures (section 121). Everything on that
   screen is in it, so look before you share one.
Settings (atlas-settings.json, desk): clipFolder, clipCopy, clipSound.
NOT tested: your own voice and microphone, full-screen games (some give a black picture), several screens, starting Steam games.

107. RESEARCH WHEN THE SEARCH SITE WANTS A HUMAN CHECK (2026-12-31)
-------------------------------------------------------------------
DuckDuckGo sometimes shows "Select all squares containing a duck" instead of results. Atlas used to take a link in that page's menu for a
result and end up at a page for downloading their browser. Now:
 - He only follows real search results, never menus, footers or ads.
 - He never answers a human check. He leaves that site alone for 15 minutes, searches Wikipedia instead, and says so in the job.
 - You can do the check yourself: Copilot tab, "Open his browser", and search for something there.
 - With a braveKey or tavilyKey in config.json he uses that search first, so no search page is needed.
Wikipedia is good for facts, not for news, prices or shops. Setting (atlas-settings.json, desk): searchBackup.
NOT tested: research with a real search key.

108. THE MICROPHONE KEY (2026-12-31)
------------------------------------
Press the Pause key (top right on most full-size keyboards), talk, and stop talking: Atlas does it. It works in every program while the
Copilot is on, and Atlas's page doesn't have to be open.
 - A beep and "Atlas is listening" on the small card mean the microphone is on. He sends it after a pause of about a second. Press the
   key again to send sooner, or before you have said anything to switch it off. Cancel on the card, or ctrl+alt+F1, throws it away.
 - It behaves like the Ask Atlas card (section 105): "this" is the window you were in, and the answer shows on a card. "Atlas, clip that"
   and "open Blender" work too. Approvals still need a click.
 - The microphone is on only between the key and the pause, 30 seconds at most. The sound is turned into words on this PC and thrown away.
 - "Hey Atlas" still exists (section 27), but isn't needed for this. With both on, he may hear you twice, so switch it off.
Setting (atlas-settings.json, desk): micKey. Pause and scrolllock may be used alone; other keys need ctrl, alt or shift.
It uses the microphone chosen in Windows (Settings, System, Sound, Input). NOT tested: your own voice and room, and music playing.

109. GOODNIGHT IS A GOODNIGHT (2026-12-31)
------------------------------------------
"Good work today, Atlas. Goodnight" got the answer "I do not have a specific request to check". A check in the code meant to stop him
guessing about your calendar saw "today", and "tasks" in his answer before, and sent him off to look. A goodbye, a greeting, thanks or
praise that asks for nothing is now left alone (pleasantry.js). "Goodnight, what's on tomorrow?" is still looked up, and a goodnight that
says something about your schedule is still checked. Questions about himself ("How do you like helping me with tasks?") are left alone
too. When he goes to rest without a word, he now says goodnight instead of apologizing.
"Goodnight, remind me at 9 tomorrow to call the dentist" set nothing, because he typed the reminder as code in his answer. A tool call
typed on a line of its own is now really made, with the same approvals as always, and never after he has read a web page or an email.

110. PLAYING LIVE (2026-12-31)
------------------------------
The Copilot can now watch one place many times a second and press the arrow keys by himself, as in a game of 2048. Open the game, press
the Ask Atlas key or the Pause key and say "Play 2048". You get one card for the whole round. Approve it, and he plays until he has the
2048 tile, the game is over, the time is up (20 minutes unless you say otherwise, 30 at most) or you stop him.
 - "Get to the 512 tile" and "play for 5 minutes" work. "Play 2048 in your own browser" plays in his Chrome, so you can go on working.
 - In your own window he plays only while that window is in front. Use the mouse or keyboard and he waits; look at another window and the
   card says "Paused". Your stop key and Stop on the card end it at once.
 - One yes covers only the arrow keys, only in that window, only on that page. A page that is off limits (section 103) ends the round, and
   so does another page or a changed window size. He never suggests playing by himself.
How he does it: his model finds the board and reads the tiles once. After that code recognizes each tile, about 14 looks a second, and asks
the model only about new ones. After every move the board has to be what the rules say, or he looks again.
The moves in 2048 come from a look-ahead in code, not from his model. Say "Play 2048 by yourself" and he chooses every move with his own
judgement. That is slower and usually ends around 256 or 512.
Other games: he presses only arrow keys, and without a rule book (desk/games.js) his model decides from the picture, once or twice a second.
Fine for slow puzzles, too slow for Snake or anything that doesn't wait.
Pages in his own browser that work in the background ("workers") now run; before, they stayed frozen and some games had no tiles. His
browser also can't reach this PC or your home network through WebSockets any more, which the old block missed.
Tested on play2048.co in a real Chrome window: the 2048 tile after 947 moves in 7 minutes. Setting (atlas-settings.json, desk): liveMinutes.
NOT tested: other 2048 sites and apps, games in full screen, several screens, and a game without known rules on a real page.

111. "PLAY 2048" IN PLAIN WORDS (2026-12-31)
-------------------------------------------
Asked to "open 2048 in the browser and play until you win", he searched Google and looked for a link that wasn't there, then only opened
the website, then said he can't play games and offered to write a script. The plan for it now comes from code, at once:
 - "Play 2048", "play 2048 to the 512 tile", "play it for 10 minutes" (when the game just came up) or "play it again" gives the card straight
   away. A game open in the window in front is played there. Otherwise he opens play2048.co in his own browser window. Name another site
   ("play 2048 at ...") and he goes there.
 - If the last game in his browser is finished, or had already reached the tile you ask for, he starts a new one. The card says so. In your
   own window he presses "Play Again" only as a step you see on the card.
 - With the Copilot switched off he says where to switch it on.
 - Anything longer ("play 2048, then ...") goes to his model as before. It now knows that he can play, and when it still says he can't, or wants
   to write a script, it is sent back to make the plan.
He still starts only after your yes. Tested with his real model on play2048.co, in his own browser: three short games in a row.
NOT tested: the site's own message after a game is won there.

112. 2048: WHEN THE PAGE MOVES UNDER HIM (2026-12-31)
-----------------------------------------------------
A game in his own browser was lost after 202 moves with 128 as the biggest tile. He looked for the board once, at the start. If the page moved
after that (a banner, an advert, somebody scrolling), he saw the tiles half cut off, took a 32 for a 256 or a 16, and played on from that.
 - After every move he now checks that the lines between the cells are where they were. If not, he finds the board again and goes on; the
   card says "The board moved. Finding it again."
 - A second reading that still breaks the rules of the game is no longer believed. He looks for the board again first.
 - If the board is gone, he stops and says that he lost sight of it, instead of pressing keys blindly.
 - A banner over the edge of the board (play2048.co shows "Welcome to 2048" there) no longer keeps him from finding the exact lines.
 - The end of every round is in the server window: moves, biggest tile, misreads, how often he had to find the board.
He can still lose: with every tile read right, the look-ahead reached 2048 in 23 of 24 pretend games.
NOT known for certain: what moved in the game that was lost; no pictures are kept. A shift of 30 pixels gave the same kind of misreading.

113. NO MORE FLASHING WHILE HE PLAYS (2026-12-31)
-------------------------------------------------
While he played in his own browser, its window flashed about ten times a second: for every picture of the board Chrome showed just that piece in
the corner and left the rest white. Now Chrome sends him every new picture of the page by itself, and he cuts the board out. The window
stays as it is, so it can be filmed. He also plays faster, because he sees a change after about 20 ms.
 - When a page is slow to answer a key, he waits up to 1.2 seconds for it where the rules say that something must happen. Before, he pressed
   another key after a third of a second and then had to find his way back.
Checked from outside, on photographs of a real window during play: the old way flashed in 91 of 198, the new one in none of 192.
For a video: close the bar at the top of his browser ("unsupported command-line flag") with its X first, and mind that
play2048.co shows adverts beside the game.
Two full games in real windows with this: 2048 after 962 and 1026 moves, in about 8 minutes each. At the end the site shows "You Win".
NOT tested: recording programs themselves, and playing with his window minimized.

114. THE STACK TAB: HOW ATLAS IS CONNECTED (2026-12-31)
-------------------------------------------------------
A new tab next to Copilot, in the control center and the phone app. It is a live map of everything Atlas is made of:
 - At the top, where you talk to him: this PC, the phone, the glasses and phone calls, and Tailscale, which the last three come through.
 - In the middle, Atlas himself (the server) with what lives inside it: memory, personality, journal, heartbeat, task queue and your OK.
 - Below, a branch for everything he uses: Ollama and its models, the voice, Atlas Hub, Composio, the Copilot, the web, the workshop
   (Docker), the home and the link to Artisan. Each service hangs on the connector it really uses, Atlas Hub or Composio.
A green dot means ready, orange working, a ring off or not set up, a red square a problem. A dashed box is a cloud service; everything else
runs on your own devices. Lines move while something works. Click a part to read what it does and see its connections lit; Escape closes it.
The map updates by itself while the tab is open, and doesn't ask for anything while it is closed. Tailscale, Docker, the voice and the phone
line are checked at most every 20 seconds. It shows no keys, addresses or anything from your mail, memory or chat. Ctrl+K "stack" opens it.
"Connected" means signed in the last time he looked. The map itself never calls your accounts to find out.

115. ROBOT CHECKS: HE ASKS YOU, THEN GOES ON (2026-12-31)
---------------------------------------------------------
Some sites want proof that a person is there ("I'm not a robot", "Verify you are human"). Atlas never answers such a check and doesn't hide from
it. Now he asks you to do it, and carries on:
 - In a Copilot job he stops at the check, brings his browser window up and pings you, on the PC and on your phone. Do the check in that window.
   He sees that it is gone and goes on by himself; you don't have to press anything on the card. It has to be done on the PC.
 - "I've done it" makes him look at once. "Stop" or "Skip this page" goes on without it. He waits 30 minutes (atlas-settings.json, desk:
   robotMinutes); the waiting doesn't count as working time.
 - A box inside a form: he fills in the form first and asks you before he presses the button. Sending still needs its own yes.
 - When he reads a page for a chat answer or a work session and meets a check, he asks whether to open it in his browser ("Open it" or "Skip").
   That needs the Copilot to be switched on. He waits 10 minutes. He doesn't ask for work he started himself, for jobs from Artisan, or in a work
   session during your quiet hours.
 - On the search page he asks too. Only if nobody does it he uses Wikipedia, as in section 107.
Checks that let the browser in after a few seconds by themselves don't ping you. If he is wrong and there is no check, press "I've done it" and
then "Go on anyway".
Some sites don't allow automated use even after you did their check. That is up to the site's terms.
Tested on made-up pages. On the demo pages of Google reCAPTCHA and hCaptcha he finds the real box; five ordinary pages gave no false alarm.
NOT tested: a real full-page check (Cloudflare), and doing a real check in his browser. Some sites may keep showing it, because Chrome is being steered by a program.

116. NO MORE TALK OF A CARD THAT ISN'T THERE (2026-12-31)
---------------------------------------------------------
Asked to play a game or do something on the screen, he sometimes answered "Approve the card and I'll start" without making the plan. The answer
card then only had "Ask more" and "Close", and nothing could be approved. Now that sentence can't stand by itself: he is sent back once to make
the plan, and if he still only talks, the plan is made from your own words. Either way the card with the steps and "Approve" appears. If no plan
can be made, he says so and names no card. Nothing starts without your approval, as before.
Measured with the real model on pretend Windows: atlas-dev-tests/card_live_run.sh.

117. NO MORE EMPTY PROMISES (2026-12-31)
----------------------------------------
"I'll look for three facts about that." and then nothing: once his reply ends, nothing happens after it. Now, when you asked for something and his
reply only says that he will do it, he is sent back (twice at most) to do it in the same reply. If he still only promises, he says plainly that
nothing was looked up or done. Questions back to you, plans for later ("I'll check again tomorrow") and small talk are left alone.
The same when you say "search the web for ..." and he answers from memory: he is sent back once to really search. If he still doesn't, the
search is made with your own words. If even that isn't possible, the answer ends with "I didn't search the web for this. It's from what I already
know."
A reply that ends with "I'll try a different search" gets the same push. It doesn't cover work sessions, or other replies that did one part and
only promise the rest.

121. A SANDBOX BOARD YOU CAN WORK ON (2027-01-01)
-------------------------------------------------
The boards from section 98 can be arranged, filled with your own things, and used to get things done.
Arrange it
 - Drag a box by the dots in its corner. Drag the corner at the bottom right to make it bigger or smaller. With the keyboard: the arrow keys on
   the same two spots. "..." on a box has the same things as buttons (handy on a phone), and also Pin to the top and Collapse.
 - It is saved. Refresh keeps your order, sizes and pins, and a pinned box stays even when Atlas doesn't find it any more.
Add your own
 - Note, Checklist, Table, Link and Picture, with the buttons above the board. You can also drop or paste a picture. Numbers in a table can be added up.
 - New starts an empty board. Refresh and Atlas's tidying never take your boxes away. Undo takes back the last changes to the board, up to a
   removed box. It can't take back something already done in Todoist, your calendar or an email.
Act from a box
 - To-dos: the checkbox marks it done in Todoist, the line below adds one. Calendar: New event.
 - Email: Reply (say in a few words what you want, Atlas writes it, you read and change it, and only Send sends it) and Add to calendar (Atlas
   fills in the date he finds in the email; check it, then add it). Your own press on the button is the approval, as on the Board tab.
Ask Atlas
 - "Add a budget table to the board", "move the deadlines to the top", "tick off the charger", "what's the nearest deadline on my board?",
   "undo that". He doesn't remove a box of yours unless you ask for that.
 - A link only gets on the board when you gave the address or he found it in a web search. Never an address out of an email.
Pictures
 - When you ask for pictures ("add a note about my desk, with pictures"), he adds fitting ones he has: pictures you sent in chat, your clips and
   screenshots (section 106), and previews from his workspace. "Take a screenshot and put it on the board" works too. Also for pages he builds.
 - To know what is in them, a model on this PC looks at each picture once and the description is kept in data/sandbox/pictures.json. Nothing leaves
   the PC. That only happens when you ask for pictures. With more than 16 new pictures he looks at the newest 16, and at the next ones another time.
 - He can't use pictures from the web or out of your email. The descriptions can be wrong; take a picture off with the X on its box.
 - A board has its own copies of its pictures, in data/sandbox/pictures. They go a day or more after no board shows them any more.
