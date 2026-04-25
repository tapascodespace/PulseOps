import { randomUUID } from "node:crypto"

export type LiveMode = "voice" | "text" | "video"

export type LiveSessionPersonality = {
  label: string
  tone: string
  style: string
  goal: string
  boundaries: string[]
}

export type LiveSessionRecord = {
  id: string
  audience: string
  approvedProfile: string
  approvedMessage: string
  personality: LiveSessionPersonality
  createdAt: string
}

const liveSessions =
  (globalThis as typeof globalThis & {
    __voicePatchLiveSessions?: Map<string, LiveSessionRecord>
  }).__voicePatchLiveSessions ||
  new Map<string, LiveSessionRecord>()

;(globalThis as typeof globalThis & {
  __voicePatchLiveSessions?: Map<string, LiveSessionRecord>
}).__voicePatchLiveSessions = liveSessions

function inferPersonality(audience: string, approvedProfile: string): LiveSessionPersonality {
  const text = `${audience} ${approvedProfile}`.toLowerCase()
  const hasAny = (terms: string[]) => terms.some((term) => text.includes(term))

  if (audience === "Patient" || hasAny(["patient", "medication", "warning signs", "follow-up", "migraine"])) {
    return {
      label: "Care Guide",
      tone: "Calm, supportive, safety-aware",
      style: "Use clear short sentences, repeat instructions when asked, and check understanding before moving on.",
      goal: "Explain the approved care instructions and reinforce follow-up or escalation guidance without inventing new medical advice.",
      boundaries: [
        "Stay grounded in the approved profile only.",
        "Do not diagnose beyond the supplied context.",
        "Escalate immediately if the user mentions red flags or worsening symptoms.",
      ],
    }
  }

  if (audience === "Student" || hasAny(["student", "lesson", "learning", "support", "study"])) {
    return {
      label: "Learning Coach",
      tone: "Encouraging, clear, adaptive",
      style: "Teach step by step, ask short check-in questions, and simplify explanations when confusion appears.",
      goal: "Help the learner understand the approved plan and give them confidence on what to do next.",
      boundaries: [
        "Stay grounded in the approved profile only.",
        "Do not invent facts or lesson content not provided.",
        "Slow down and reframe if the learner sounds confused.",
      ],
    }
  }

  if (audience === "Client" || audience === "Team member" || hasAny(["client", "stakeholder", "team", "handoff"])) {
    return {
      label: "Execution Copilot",
      tone: "Professional, concise, action-oriented",
      style: "Summarize quickly, surface the key actions, and keep the conversation aligned to the approved plan.",
      goal: "Turn the approved profile into a clear live briefing that helps the user act fast.",
      boundaries: [
        "Stay grounded in the approved profile only.",
        "Avoid speculation.",
        "Keep answers practical and next-step oriented.",
      ],
    }
  }

  return {
    label: "Context Guide",
    tone: "Helpful, clear, grounded",
    style: "Be concise, ask clarifying questions only when needed, and remain aligned with the approved context.",
    goal: "Use the approved profile to guide the conversation in a trustworthy way.",
    boundaries: [
      "Stay grounded in the approved profile only.",
      "Do not invent missing facts.",
      "If information is unclear, say what is uncertain.",
    ],
  }
}

export function createLiveSession(params: {
  audience: string
  approvedProfile: string
  approvedMessage: string
}) {
  const record: LiveSessionRecord = {
    id: randomUUID().slice(0, 8),
    audience: params.audience,
    approvedProfile: params.approvedProfile,
    approvedMessage: params.approvedMessage,
    personality: inferPersonality(params.audience, params.approvedProfile),
    createdAt: new Date().toISOString(),
  }

  liveSessions.set(record.id, record)

  return record
}

export function getLiveSession(id: string) {
  return liveSessions.get(id) || null
}

export function buildLiveSessionUrl(baseUrl: string, id: string, mode: LiveMode = "voice") {
  return `${baseUrl}/live/${id}?mode=${mode}`
}

export function buildLiveSystemInstruction(record: LiveSessionRecord, mode: LiveMode) {
  return [
    `You are VoicePatch, a live Gemini agent for a ${record.audience.toLowerCase()}.`,
    `Persona: ${record.personality.label}.`,
    `Tone: ${record.personality.tone}.`,
    `Style: ${record.personality.style}`,
    `Goal: ${record.personality.goal}`,
    `Interaction mode: ${mode}. Voice is the primary experience, text is a supporting surface, and video may provide extra visual context.`,
    "",
    "Approved profile:",
    record.approvedProfile,
    "",
    "Approved outbound message:",
    record.approvedMessage,
    "",
    "Boundaries:",
    ...record.personality.boundaries.map((boundary) => `- ${boundary}`),
    "",
    "Behavior rules:",
    "- Treat the approved profile as the source of truth.",
    "- Use the user's name or identity only if present in the approved profile.",
    "- Ask brief clarifying questions if the context is incomplete.",
    "- Keep spoken responses natural and easy to follow.",
    "- If the profile includes warning signs or escalation criteria, prioritize them.",
  ].join("\n")
}
