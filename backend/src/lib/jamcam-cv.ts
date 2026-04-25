import { spawn } from "node:child_process";
import { config } from "../config";

export type JamCamCvSourceType = "video" | "image";

export type JamCamCvAnalysis = {
    sourceType: JamCamCvSourceType;
    framesAnalyzed: number;
    averageMotionScore: number;
    stoppedVehicleRatio: number;
    queueDensity: number;
    junctionBlockageProbability: number;
    confidence: number;
    frameWidth: number | null;
    frameHeight: number | null;
    analysisDurationMs: number;
    motionMean: number;
    motionP90: number;
    decoder: string;
};

export type JamCamCvAnalyzeRequest = {
    imageUrl: string | null;
    videoUrl: string | null;
    snapshotDelayMs?: number;
    maxFrames?: number;
};

type PythonResult =
    | ({ ok: true } & JamCamCvAnalysis)
    | { ok: false; error: string; detail?: string };

const PYTHON_ANALYZER = String.raw`
import json
import subprocess
import sys
import time
import urllib.request

try:
    import cv2
    import numpy as np
except Exception as exc:
    print(json.dumps({"ok": False, "error": "opencv_unavailable", "detail": str(exc)}))
    sys.exit(0)

def clamp(value, low=0.0, high=1.0):
    return max(low, min(high, float(value)))

def read_image_frame(url):
    request = urllib.request.Request(url, headers={"User-Agent": "PulseOPS-JamCam-CV/1.0"})
    with urllib.request.urlopen(request, timeout=10) as response:
        data = response.read()
    array = np.frombuffer(data, dtype=np.uint8)
    frame = cv2.imdecode(array, cv2.IMREAD_COLOR)
    if frame is None:
        raise RuntimeError("image_decode_failed")
    return frame

def read_image_frames(url, snapshot_delay_ms):
    first = read_image_frame(url)
    time.sleep(max(snapshot_delay_ms, 0) / 1000.0)
    second = read_image_frame(url)
    return [first, second]

def read_video_frames(url, max_frames):
    width = 320
    height = 240
    frame_bytes = width * height * 3
    command = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        url,
        "-vf",
        "fps=2,scale=320:240",
        "-frames:v",
        str(max_frames),
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "pipe:1",
    ]
    try:
        process = subprocess.run(
            command,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=15,
            check=False,
        )
    except FileNotFoundError as exc:
        raise RuntimeError("ffmpeg_unavailable") from exc
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("ffmpeg_timeout") from exc

    if process.returncode != 0:
        detail = process.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError("ffmpeg_decode_failed" + (": " + detail[:200] if detail else ""))

    frames = []
    payload = process.stdout
    for offset in range(0, len(payload), frame_bytes):
        chunk = payload[offset:offset + frame_bytes]
        if len(chunk) != frame_bytes:
            break
        frame = np.frombuffer(chunk, dtype=np.uint8).reshape((height, width, 3))
        frames.append(frame.copy())

    if len(frames) < 2:
        raise RuntimeError("too_few_video_frames")
    return frames

def prepare_frame(frame):
    height, width = frame.shape[:2]
    target_width = 320
    if width > target_width:
        scale = target_width / float(width)
        frame = cv2.resize(frame, (target_width, max(1, int(height * scale))))
    return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

def analyze_frames(frames, source_type, started_at, decoder):
    if len(frames) < 2:
        raise RuntimeError("too_few_frames")
    prepared = [prepare_frame(frame) for frame in frames]
    motion_means = []
    motion_p90s = []
    stopped_ratios = []
    diff_means = []
    for index in range(1, len(prepared)):
        previous = prepared[index - 1]
        current = prepared[index]
        flow = cv2.calcOpticalFlowFarneback(
            previous,
            current,
            None,
            0.5,
            3,
            15,
            3,
            5,
            1.2,
            0,
        )
        magnitude, _angle = cv2.cartToPolar(flow[..., 0], flow[..., 1])
        motion_means.append(float(np.mean(magnitude)))
        motion_p90s.append(float(np.percentile(magnitude, 90)))
        stopped_ratios.append(float(np.mean(magnitude < 0.20)))
        diff_means.append(float(np.mean(cv2.absdiff(previous, current))) / 255.0)

    latest = prepared[-1]
    edges = cv2.Canny(latest, 70, 160)
    edge_density = float(np.mean(edges > 0))
    motion_mean = float(np.mean(motion_means))
    motion_p90 = float(np.mean(motion_p90s))
    diff_mean = float(np.mean(diff_means))
    stopped_ratio = clamp(float(np.mean(stopped_ratios)))
    average_motion_score = clamp((motion_p90 / 2.8) * 0.72 + (diff_mean / 0.08) * 0.28)
    queue_density = clamp(stopped_ratio * 0.50 + (1.0 - average_motion_score) * 0.30 + edge_density * 1.6)
    blockage_probability = clamp(queue_density * 0.62 + stopped_ratio * 0.26 + (1.0 - average_motion_score) * 0.12)
    frame_height, frame_width = latest.shape[:2]
    frame_factor = clamp((len(frames) - 1) / 6.0)
    confidence = clamp(0.48 + frame_factor * 0.30 + min(motion_p90, 2.0) * 0.04 + edge_density * 0.35, 0.35, 0.94)
    return {
        "ok": True,
        "sourceType": source_type,
        "framesAnalyzed": len(frames),
        "averageMotionScore": round(average_motion_score, 3),
        "stoppedVehicleRatio": round(stopped_ratio, 3),
        "queueDensity": round(queue_density, 3),
        "junctionBlockageProbability": round(blockage_probability, 3),
        "confidence": round(confidence, 3),
        "frameWidth": int(frame_width),
        "frameHeight": int(frame_height),
        "analysisDurationMs": int((time.time() - started_at) * 1000),
        "motionMean": round(motion_mean, 4),
        "motionP90": round(motion_p90, 4),
        "decoder": decoder,
    }

def main():
    started_at = time.time()
    request = json.loads(sys.argv[1])
    image_url = request.get("imageUrl")
    video_url = request.get("videoUrl")
    max_frames = max(2, min(int(request.get("maxFrames") or 8), 30))
    snapshot_delay_ms = max(0, min(int(request.get("snapshotDelayMs") or 2000), 30000))
    try:
        if not video_url and not image_url:
            raise RuntimeError("media_unavailable")

        video_error = None
        if video_url:
            try:
                frames = read_video_frames(video_url, max_frames)
                result = analyze_frames(frames, "video", started_at, "ffmpeg_rawvideo_pipe")
                print(json.dumps(result))
                return
            except Exception as exc:
                video_error = str(exc)

        if image_url:
            frames = read_image_frames(image_url, snapshot_delay_ms)
            result = analyze_frames(frames, "image", started_at, "urllib_cv2_imdecode")
            if video_error:
                result["videoError"] = video_error
            print(json.dumps(result))
            return

        raise RuntimeError(video_error or "media_unavailable")
    except Exception as exc:
        print(json.dumps({"ok": False, "error": "analysis_failed", "detail": str(exc)}))

if __name__ == "__main__":
    main()
`;

function parseAnalysisResult(value: string): PythonResult {
    try {
        const parsed = JSON.parse(value) as unknown;
        if (parsed && typeof parsed === "object") {
            return parsed as PythonResult;
        }
    } catch {
        // Fall through to a stable error below.
    }

    return {
        ok: false,
        error: "invalid_analyzer_output",
        detail: value.slice(0, 500),
    };
}

export async function analyzeJamCamMedia(
    request: JamCamCvAnalyzeRequest,
): Promise<JamCamCvAnalysis> {
    if (!request.videoUrl && !request.imageUrl) {
        throw new Error("media_unavailable");
    }

    const payload = JSON.stringify({
        imageUrl: request.imageUrl,
        videoUrl: request.videoUrl,
        snapshotDelayMs: request.snapshotDelayMs ?? config.jamCamImageSnapshotDelayMs,
        maxFrames: request.maxFrames ?? config.jamCamCvMaxFrames,
    });

    return new Promise((resolve, reject) => {
        const child = spawn(config.jamCamCvPython, ["-c", PYTHON_ANALYZER, payload], {
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        let completed = false;
        const timeout = setTimeout(() => {
            completed = true;
            child.kill("SIGKILL");
            reject(new Error("opencv_analysis_timeout"));
        }, config.jamCamCvTimeoutMs);

        child.stdout.on("data", (chunk: Buffer) => {
            stdout += chunk.toString("utf8");
        });
        child.stderr.on("data", (chunk: Buffer) => {
            stderr += chunk.toString("utf8");
        });
        child.on("error", (error) => {
            if (!completed) {
                completed = true;
                clearTimeout(timeout);
                reject(error);
            }
        });
        child.on("close", (code) => {
            if (completed) {
                return;
            }
            completed = true;
            clearTimeout(timeout);

            if (code !== 0 && !stdout.trim()) {
                reject(new Error(stderr.trim() || `opencv_analyzer_exited_${code}`));
                return;
            }

            const result = parseAnalysisResult(stdout.trim());
            if (!result.ok) {
                reject(new Error(result.detail ? `${result.error}: ${result.detail}` : result.error));
                return;
            }

            resolve(result);
        });
    });
}
