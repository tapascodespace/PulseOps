"use client";

import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { MessageSquare, ChevronRight, Send } from "lucide-react";
import { usePulseOpsStore } from "@/stores/pulseops-store";
import { TextDecipher } from "@/components/shared/TextDecipher";
import { ConfidenceBadge } from "@/components/shared/ConfidenceBadge";

const quickActions = [
  "Why is this route degrading?",
  "Show me high-risk buses",
  "What should I do next?",
];

export function CopilotPanel() {
  const {
    decision,
    selectedRoute,
    decisionLoading,
    decisionError,
    chatMessages,
    addChatMessage,
    copilotOpen,
    setCopilotOpen,
  } = usePulseOpsStore();
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  function handleSend(text?: string) {
    const msg = text || input.trim();
    if (!msg) return;
    setInput("");
    addChatMessage({ role: "user", content: msg });

    setTimeout(() => {
      const answer = decision?.copilot?.answer;
      if (answer) {
        addChatMessage({
          role: "assistant",
          content: `${answer.situation} ${answer.cause}\n\n**Recommended action:** ${answer.recommended_action}\n\n**Expected impact:** ${answer.expected_impact}`,
        });
      } else {
        addChatMessage({
          role: "assistant",
          content: decisionError
            ? `The live decision feed for Route ${selectedRoute} is unavailable right now: ${decisionError}.`
            : decisionLoading
              ? `I’m still loading the live decision for Route ${selectedRoute}. Try again shortly.`
              : `I don't have a live copilot answer for Route ${selectedRoute} yet.`,
        });
      }
    }, 600);
  }

  if (!copilotOpen) {
    return (
      <button
        type="button"
        onClick={() => setCopilotOpen(true)}
        className="absolute right-0 top-1/2 -translate-y-1/2 z-40 glass backdrop-blur-[16px] rounded-l-[12px] p-2 hover:bg-[rgba(255,255,255,0.06)] transition-all duration-300 hover:scale-105"
        aria-label="Open copilot"
      >
        <ChevronRight
          size={16}
          className="text-[var(--accent-cyan)] rotate-180"
        />
      </button>
    );
  }

  return (
    <aside className="w-[360px] shrink-0 border-l border-[var(--glass-border)] glass-strong backdrop-blur-[24px] flex flex-col h-full">
      <div className="flex items-center justify-between px-3 h-10 bg-[rgba(37,42,49,0.5)] border-b border-[var(--glass-border)]">
        <div className="flex items-center gap-2">
          <MessageSquare size={14} className="text-[var(--accent-cyan)]" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
            Copilot
          </span>
        </div>
        <button
          type="button"
          onClick={() => setCopilotOpen(false)}
          className="text-[var(--text-muted)] hover:text-[var(--text-secondary)] text-xs"
        >
          —
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {chatMessages.length === 0 && (
          <div className="space-y-2">
            <p className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-[0.05em] font-semibold">
              Quick Actions
            </p>
            {quickActions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() =>
                  handleSend(
                    q === quickActions[0]
                      ? `Why is Route ${selectedRoute} degrading?`
                      : q
                  )
                }
                className="block w-full text-left px-3 py-2 text-[13px] text-[var(--accent-cyan)] glass-inner hover:bg-[rgba(255,255,255,0.07)] transition-all duration-300 rounded-[10px] hover:scale-[1.01]"
              >
                {q === quickActions[0] ? `Why is Route ${selectedRoute} degrading?` : q}
              </button>
            ))}
          </div>
        )}

        <AnimatePresence>
          {chatMessages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={`${
                msg.role === "user"
                  ? "ml-8 bg-[rgba(47,52,60,0.5)] rounded-[8px]"
                  : "mr-4 bg-[rgba(37,42,49,0.5)] border-l-2 border-[var(--accent-cyan-dim)] rounded-[8px]"
              } p-3`}
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-muted)] mb-1">
                {msg.role === "user" ? "You" : "PulseOps AI"}
              </p>
              {msg.role === "assistant" ? (
                <TextDecipher
                  text={msg.content}
                  className="text-[13px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap"
                />
              ) : (
                <p className="text-[13px] text-[var(--text-primary)] leading-relaxed">
                  {msg.content}
                </p>
              )}
              {msg.role === "assistant" && decision?.copilot?.answer && (
                <div className="mt-2">
                  <ConfidenceBadge
                    confidence={decision.copilot.answer.confidence}
                  />
                </div>
              )}
            </motion.div>
          ))}
        </AnimatePresence>
        <div ref={bottomRef} />
      </div>

      <div className="p-3 border-t border-[var(--glass-border)]">
        <div className="flex items-center gap-2 glass-inner px-3 py-2 rounded-[12px]">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSend()}
            placeholder="Type a question..."
            className="flex-1 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
          />
          <button
            type="button"
            onClick={() => handleSend()}
            className="text-[var(--accent-cyan)] hover:text-[var(--accent-cyan-bright)] transition-colors"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
