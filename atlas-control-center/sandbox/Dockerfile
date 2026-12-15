# The container Atlas's code (and CAD) runs in. Built once by the control center as "atlas-sandbox:1".
# Runs as an unprivileged user with no network, a read-only root, all capabilities dropped and time, memory and
# process limits (see workspace.js). It only ever sees a copy of the atlas-workspace folder at /workspace.
FROM python:3.12-slim-bookworm

RUN apt-get update \
 && apt-get install -y --no-install-recommends nodejs npm openscad xvfb xauth libgl1-mesa-dri fonts-dejavu-core \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir pytest==8.3.4 \
 && useradd -u 1000 -m -d /home/atlas atlas

ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 LIBGL_ALWAYS_SOFTWARE=1
USER 1000:1000
WORKDIR /workspace
LABEL atlas.sandbox="1"
