import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

export function getServerEnvValue(key: string) {
  if (process.env[key]) {
    return process.env[key]
  }

  const envPath = path.resolve(process.cwd(), "..", ".env")

  if (!existsSync(envPath)) {
    return undefined
  }

  const file = readFileSync(envPath, "utf8")

  for (const line of file.split(/\r?\n/)) {
    const trimmed = line.trim()

    if (!trimmed || trimmed.startsWith("#")) {
      continue
    }

    const separatorIndex = trimmed.indexOf("=")

    if (separatorIndex === -1) {
      continue
    }

    const envKey = trimmed.slice(0, separatorIndex).trim()

    if (envKey !== key) {
      continue
    }

    return trimmed.slice(separatorIndex + 1).trim().replace(/^["']|["']$/g, "")
  }

  return undefined
}
