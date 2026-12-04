#!/usr/bin/env bash
# Installs the open-source AI engines into isolated virtualenvs (their PyTorch versions conflict).
#
#   ./setup_engines.sh                      # chatterbox + latentsync (recommended, fits a 16 GB T4)
#   ./setup_engines.sh chatterbox latentsync musetalk indicf5
#
# Env: ENGINES_DIR (default ~/avatar-engines), HF_TOKEN (required for indicf5; recommended for speed)
set -euo pipefail

E="${ENGINES_DIR:-$HOME/avatar-engines}"
ENGINES=("$@"); [ ${#ENGINES[@]} -eq 0 ] && ENGINES=(chatterbox latentsync)
mkdir -p "$E/venvs" "$E/models"
log() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

command -v ffmpeg >/dev/null || { log "Installing ffmpeg"; (sudo -n true 2>/dev/null && SUDO=sudo || SUDO=""); $SUDO apt-get update -qq && $SUDO apt-get install -y -qq ffmpeg; }
if ! fc-list 2>/dev/null | grep -qi "Noto Sans Devanagari"; then
  log "Installing Noto fonts (Devanagari subtitles)"
  (sudo -n true 2>/dev/null && SUDO=sudo || SUDO=""); $SUDO apt-get install -y -qq fonts-noto-core >/dev/null 2>&1 || echo "  (could not install fonts-noto-core; Hindi subtitles need a Devanagari font)"
fi
python3 -m pip install -q -U uv "huggingface_hub[cli]"
HFCLI="$(command -v hf || command -v huggingface-cli)"

for engine in "${ENGINES[@]}"; do
case "$engine" in
  chatterbox)
    log "Chatterbox Multilingual (MIT) → $E/venvs/chatterbox"
    uv venv -q --python 3.11 "$E/venvs/chatterbox"
    uv pip install -q --python "$E/venvs/chatterbox/bin/python" "chatterbox-tts @ git+https://github.com/resemble-ai/chatterbox.git"
    "$E/venvs/chatterbox/bin/python" -c "from chatterbox.mtl_tts import ChatterboxMultilingualTTS; print('chatterbox import ok')"
    ;;
  latentsync)
    log "LatentSync 1.5 (Apache-2.0) → $E/LatentSync"
    [ -d "$E/LatentSync" ] || git clone -q https://github.com/bytedance/LatentSync "$E/LatentSync"
    # Last commit before the 1.6 release: 1.5 weights need ~8 GB VRAM (1.6 needs 18 GB, too much for a T4).
    git -C "$E/LatentSync" checkout -q 7b380d6
    uv venv -q --python 3.10 "$E/venvs/latentsync"
    uv pip install -q --python "$E/venvs/latentsync/bin/python" -r "$E/LatentSync/requirements.txt" --index-strategy unsafe-best-match
    "$HFCLI" download ByteDance/LatentSync-1.5 whisper/tiny.pt latentsync_unet.pt --local-dir "$E/LatentSync/checkpoints"
    ;;
  musetalk)
    log "MuseTalk 1.5 → $E/MuseTalk (optional, heavier install)"
    [ -d "$E/MuseTalk" ] || git clone -q https://github.com/TMElyralab/MuseTalk "$E/MuseTalk"
    uv venv -q --python 3.10 "$E/venvs/musetalk"
    P="$E/venvs/musetalk/bin/python"
    uv pip install -q --python "$P" torch==2.0.1 torchvision==0.15.2 torchaudio==2.0.2 --index-url https://download.pytorch.org/whl/cu118
    uv pip install -q --python "$P" -r "$E/MuseTalk/requirements.txt" openmim pip setuptools wheel
    "$P" -m mim install -q mmengine "mmcv==2.0.1" "mmdet==3.1.0" "mmpose==1.1.0"
    M="$E/MuseTalk/models"; mkdir -p "$M"/{musetalk,musetalkV15,syncnet,dwpose,face-parse-bisent,sd-vae,whisper}
    "$HFCLI" download TMElyralab/MuseTalk --local-dir "$M" --include "musetalkV15/musetalk.json" "musetalkV15/unet.pth" "musetalk/musetalk.json" "musetalk/pytorch_model.bin"
    "$HFCLI" download stabilityai/sd-vae-ft-mse --local-dir "$M/sd-vae" --include "config.json" "diffusion_pytorch_model.bin"
    "$HFCLI" download openai/whisper-tiny --local-dir "$M/whisper" --include "config.json" "pytorch_model.bin" "preprocessor_config.json"
    "$HFCLI" download yzd-v/DWPose --local-dir "$M/dwpose" --include "dw-ll_ucoco_384.pth"
    "$HFCLI" download ByteDance/LatentSync --local-dir "$M/syncnet" --include "latentsync_syncnet.pt"
    uv pip install -q --python "$P" gdown
    "$E/venvs/musetalk/bin/gdown" --id 154JgKpzCPW82qINcVieuPH3fZ2e0P812 -O "$M/face-parse-bisent/79999_iter.pth"
    curl -sL https://download.pytorch.org/models/resnet18-5c106cde.pth -o "$M/face-parse-bisent/resnet18-5c106cde.pth"
    ;;
  indicf5)
    log "IndicF5 (AI4Bharat) → $E/venvs/indicf5"
    [ -n "${HF_TOKEN:-}" ] || { echo "HF_TOKEN is required: accept the model terms at huggingface.co/ai4bharat/IndicF5 and create a read token."; exit 1; }
    uv venv -q --python 3.10 "$E/venvs/indicf5"
    uv pip install -q --python "$E/venvs/indicf5/bin/python" "git+https://github.com/ai4bharat/IndicF5.git" soundfile transformers
    ;;
  *) echo "Unknown engine: $engine (choose: chatterbox latentsync musetalk indicf5)"; exit 1 ;;
esac
done

log "Done. Engines installed in $E"
echo "Start the worker with:  ENGINES_DIR=$E python -m avatar_worker"
