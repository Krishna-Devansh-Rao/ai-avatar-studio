# AI Avatar Studio

Your personal AI digital twin, built entirely on free and open-source tools.

**Upload photo → upload training video → analyze face & gestures → create digital twin → clone voice → type a script → pick a background → generate → download MP4.**
You only do the avatar and voice onboarding once.

```
┌────────────────────────────┐        ┌──────────────────────────────┐        ┌─────────────────────────────────────┐
│ Next.js web app (Vercel /  │  RLS   │ Supabase (free)              │ queue  │ GPU worker (Kaggle / Colab / own GPU)│
│ Cloudflare Pages, free)    │◄──────►│ Postgres · Auth · Storage    │◄──────►│ Chatterbox / IndicF5  → voice        │
│ • MediaPipe in the browser │        │ generation_jobs (realtime)   │        │ LatentSync / MuseTalk → lip-sync     │
│ • uploads, validation, UI  │        │ private buckets, signed URLs │        │ MediaPipe segmenter   → background   │
└────────────────────────────┘        └──────────────────────────────┘        │ faster-whisper        → subtitles    │
                                                                              │ FFmpeg                → final MP4    │
                                                                              └─────────────────────────────────────┘
```

| Paid tool in the original brief | Free replacement used here |
|---|---|
| HeyGen avatar + lip-sync | **LatentSync 1.5** (default) or **MuseTalk 1.5**, run on your own training footage |
| ElevenLabs voice cloning | **Chatterbox Multilingual V3** (MIT, English + Hindi) or **IndicF5** (Hindi). ElevenLabs is kept as an optional paid provider. |
| Paid GPU hosting | **Kaggle** free T4 (~30 GPU-hours/week), Colab, or your own NVIDIA GPU |
| Vercel Pro | Vercel Hobby (personal use only) or Cloudflare Pages / Netlify free tier |
| Supabase paid | Supabase Free (see limits below) |

---

## 1. Supabase (5 minutes)

1. Create a free project at <https://supabase.com>.
2. **SQL Editor →** paste and run `supabase/migrations/0001_init.sql`. This creates all tables, indexes, Row Level Security policies, the job queue functions, realtime, and the three private storage buckets.
3. **Authentication → URL Configuration:** set *Site URL* to your app URL (e.g. `http://localhost:3000`) and add `http://localhost:3000/auth/callback` (plus your production URL) to *Redirect URLs*.
4. **Project Settings → API:** copy the *Project URL*, the *anon* key and the *service_role* key. The service_role key is for the worker only.

## 2. Web app

```bash
npm install
cp .env.example .env.local      # fill NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, optional PEXELS_API_KEY
npm run dev                     # http://localhost:3000
```

`PEXELS_API_KEY` is free at <https://www.pexels.com/api/>. It enables stock backgrounds and B-roll. Without it the app says so; nothing is faked.

**Deploy:** push to GitHub → import in Vercel (or Cloudflare Pages) → add the same three env vars. Vercel Hobby is for non-commercial use; move to Cloudflare Pages or Vercel Pro if you sell videos to clients.

## 3. GPU worker (free)

The web app never renders video itself. Jobs wait in the queue until a worker picks them up, and the UI shows the real stage and any provider error.

**Kaggle (recommended, free):** open `worker/kaggle_worker.ipynb` on kaggle.com → Accelerator *GPU T4*, Internet *On* → add the secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` → set `REPO_URL` → *Run all*. The first run installs the engines in about 10–15 minutes. The worker then shows as **online** in *API Settings*.

**Your own Linux machine with an NVIDIA GPU (≥ 8 GB VRAM):**

```bash
cd worker
pip install -r requirements.txt
./setup_engines.sh                       # chatterbox + latentsync; add musetalk / indicf5 if wanted
export SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...
python -m avatar_worker
```

Optional worker env: `HF_TOKEN` (required for IndicF5), `ELEVENLABS_API_KEY` (paid), `WHISPER_MODEL` (default `small`), `LATENTSYNC_STEPS` (default 20), `GPU_COST_PER_HOUR` (for the dashboard's cost estimate), `JOB_TYPES` (e.g. `video` to split work across workers).

## 4. Using it

1. **My Avatar**: confirm consent, upload a front-facing photo, then upload or record a 30–90 s talking video. The browser validates face visibility, resolution, lighting, camera angle, audio level, noise and duration.
2. **Analyze**: MediaPipe runs in your browser and extracts landmarks, gaze, blinks, head pose, expressions, mouth movement, smile, hands, gestures and posture. It shows a timestamped report and stores a motion profile. This is landmark tracking. It does not train a generative model.
3. **Create digital twin**: the worker cuts the best frontal segments (from the analysis), normalizes them and builds a seamless ping-pong base clip.
4. **Voice Studio**: record or upload a 15–30 s sample (quality is checked live), confirm ownership, and save. The worker cleans the sample, creates the voice and renders a preview. The voice is only marked *ready* after the worker succeeds.
5. **Script to Video**: write the script, then pick the avatar, voice, language, style, emotion, speed, aspect ratio, resolution, background, subtitles, music, logo, watermark, intro/outro and B-roll, and press **Generate**. Progress goes through 8 real stages. If a stage fails you can **retry from that stage**; finished stages are reused.

## 5. Project layout

```
supabase/migrations/0001_init.sql   schema, RLS, queue RPCs (enqueue/claim/retry/cancel), storage buckets
src/app/(auth)/…                    login, register, forgot/reset password
src/app/(studio)/…                  dashboard, avatar, analysis, voice, generate, backgrounds, projects, library, settings
src/app/api/…                       generate (validation + queue), jobs, pexels proxy, status
src/lib/media/…                     browser MediaPipe analysis, video + audio quality validation
worker/avatar_worker/…              job loop, engines (pluggable), media pipeline (FFmpeg, segmentation, subtitles)
worker/runners/…                    scripts executed inside each engine's own virtualenv
worker/tests/…                      offline pipeline test on real footage + logic tests
```

**Adding a provider** (for example HeyGen or a newer lip-sync model): add a class in `worker/avatar_worker/engines/` that implements `TTSEngine` or `LipSyncEngine`, register it in `engines/__init__.py`, and add the name to the `provider` check constraint. The web app only sees provider names.

## 6. Security

- API keys never reach the browser. Pexels is proxied by `/api/pexels`. The service-role key exists only on the worker.
- Every table has RLS: users only see their own rows. Job creation goes through `enqueue_job()`, which enforces rate limits (3 active jobs, 40 per 24 h). Only the worker can mark voices or avatars as ready (database triggers).
- All buckets are private. Files live under `<user_id>/…`, are served by short-lived signed URLs, and are checked by type and size both in the browser and by bucket rules.
- Users can delete individual items, whole projects, or *all their data* (storage + rows) from Account Settings.
- Consent checkboxes are required for likeness and voice cloning. Only clone your own voice or one you are legally authorized to use.

## 7. Free-tier limits you will hit

- **Supabase Free:** 50 MB per file, 1 GB total storage, and projects pause after a week of inactivity. Keep training videos under 50 MB (the in-app recorder is tuned for this). Export longer videos at 720p, and delete old renders. Upgrading to Pro lifts the per-file limit. Raise the bucket limits in the migration and `src/lib/storage.ts` if you do.
- **Kaggle:** ~30 GPU-hours/week, 12 h sessions. The worker only runs while the notebook is running.
- **Speed:** lip-sync on a free T4 is the slow step. Expect several minutes of rendering per minute of video (HeyGen is much faster). Use `LATENTSYNC_STEPS=10` or MuseTalk for quicker drafts.
- **Quality:** LatentSync re-renders only the mouth region of your real footage, so head motion, blinks and gestures are your own. That realism comes from your recording. Photo-only mode is supported but the head stays still.
- **Hinglish:** synthesized with the Hindi model. Writing Hindi words in Devanagari and English words in Latin script works best.
- Chatterbox was archived by Resemble AI in 2026 (still MIT-licensed and usable). The provider layer lets you swap it later.

## 8. Tests

```bash
cd worker
python -m tests.test_logic                                   # queue/stage/retry logic, chunking, subtitle alignment
python -m tests.pipeline_test talking.mp4 speech.wav out/    # every non-GPU render stage on real footage
```
