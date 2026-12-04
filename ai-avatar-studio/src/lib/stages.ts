import type { JobStage } from "./types";

const mk = (pairs: [string, string][]): JobStage[] =>
  pairs.map(([key, label]) => ({ key, label, status: "pending" }));

export const VIDEO_STAGES = () =>
  mk([
    ["prepare_script", "Preparing script"],
    ["generate_voice", "Generating voice"],
    ["process_avatar", "Processing avatar"],
    ["lip_sync", "Creating lip synchronization"],
    ["render_video", "Rendering video"],
    ["apply_background", "Applying background"],
    ["add_subtitles", "Adding subtitles"],
    ["finalize", "Finalizing export"],
  ]);

export const VOICE_STAGES = () =>
  mk([
    ["prepare_sample", "Cleaning voice sample"],
    ["clone_voice", "Creating voice profile"],
    ["preview", "Generating preview"],
  ]);

export const AVATAR_STAGES = () =>
  mk([
    ["normalize", "Normalizing training footage"],
    ["face_check", "Checking face track"],
    ["build_base", "Building avatar base clip"],
  ]);
