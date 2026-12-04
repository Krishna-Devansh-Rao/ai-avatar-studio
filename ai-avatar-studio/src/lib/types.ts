export type Lang = "en" | "hi" | "hinglish";

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";
export type StageStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface JobStage {
  key: string;
  label: string;
  status: StageStatus;
  started_at?: string | null;
  finished_at?: string | null;
  error?: string | null;
  detail?: string | null;
}

export interface GenerationJob {
  id: string;
  user_id: string;
  type: "avatar_prepare" | "voice_verify" | "video";
  project_id: string | null;
  status: JobStatus;
  stage: string | null;
  stages: JobStage[];
  progress: number;
  payload: Record<string, unknown>;
  result: Record<string, unknown>;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AvatarProfile {
  id: string;
  user_id: string;
  name: string;
  photo_path: string | null;
  training_video_path: string | null;
  base_video_path: string | null;
  provider: "latentsync" | "musetalk";
  provider_avatar_id: string | null;
  status: "draft" | "uploaded" | "analyzed" | "preparing" | "ready" | "failed";
  validation: Record<string, unknown>;
  error: string | null;
  consent_confirmed: boolean;
  created_at: string;
}

export interface VoiceProfile {
  id: string;
  user_id: string;
  name: string;
  provider: "chatterbox" | "indicf5" | "elevenlabs";
  provider_voice_id: string | null;
  sample_path: string;
  sample_transcript: string | null;
  language: Lang;
  status: "pending" | "verifying" | "ready" | "failed";
  quality: Record<string, unknown>;
  settings: { speed: number; exaggeration: number; cfg_weight: number };
  preview_path: string | null;
  error: string | null;
  created_at: string;
}

export interface Background {
  id: string;
  name: string;
  kind: "image" | "video" | "color";
  source: "upload" | "pexels" | "preset";
  storage_path: string | null;
  remote_url: string | null;
  preview_url: string | null;
  color: string | null;
  category: string | null;
  attribution: string | null;
  created_at: string;
}

export interface BrollAsset {
  id: string;
  project_id: string | null;
  source: "upload" | "pexels";
  storage_path: string | null;
  remote_url: string | null;
  preview_url: string | null;
  keyword: string | null;
  start_sec: number | null;
  duration_sec: number | null;
  attribution: string | null;
}

export interface VideoProject {
  id: string;
  title: string;
  script_id: string | null;
  avatar_id: string | null;
  voice_id: string | null;
  background_id: string | null;
  settings: VideoSettings;
  status: "draft" | "queued" | "processing" | "completed" | "failed";
  created_at: string;
  updated_at: string;
}

export interface VideoGeneration {
  id: string;
  project_id: string;
  job_id: string | null;
  status: "processing" | "completed" | "failed";
  output_path: string | null;
  thumbnail_path: string | null;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  created_at: string;
}

export type SpeakingStyle =
  | "professional" | "friendly" | "energetic" | "educational"
  | "storytelling" | "casual" | "serious" | "conversational";
export type Emotion = "neutral" | "happy" | "excited" | "serious" | "curious" | "confident";
export type Aspect = "9:16" | "16:9" | "1:1";

export interface SubtitleSettings {
  enabled: boolean;
  style: "clean" | "bold" | "highlight";
  font_size: number;
  color: string;
  highlight_color: string;
  position: "bottom" | "middle";
  max_words: number;
}

export interface VideoSettings {
  language: Lang;
  style: SpeakingStyle;
  emotion: Emotion;
  speed: number;
  aspect: Aspect;
  resolution: 720 | 1080;
  subtitles: SubtitleSettings;
  voice_volume: number;
  music_path: string | null;
  music_volume: number;
  intro_path: string | null;
  outro_path: string | null;
  logo_path: string | null;
  logo_position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  watermark_text: string;
  watermark_opacity: number;
  keying: "segmentation" | "chroma";
  chroma_color: string;
}

export const DEFAULT_SETTINGS: VideoSettings = {
  language: "en",
  style: "professional",
  emotion: "neutral",
  speed: 1,
  aspect: "9:16",
  resolution: 1080,
  subtitles: {
    enabled: true,
    style: "highlight",
    font_size: 58,
    color: "#FFFFFF",
    highlight_color: "#FFB347",
    position: "bottom",
    max_words: 4,
  },
  voice_volume: 1,
  music_path: null,
  music_volume: 0.12,
  intro_path: null,
  outro_path: null,
  logo_path: null,
  logo_position: "top-right",
  watermark_text: "",
  watermark_opacity: 0.5,
  keying: "segmentation",
  chroma_color: "#00B140",
};
