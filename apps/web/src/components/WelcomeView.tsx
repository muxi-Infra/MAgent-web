import { motion } from "motion/react";
import type { FC } from "react";
import { useWebAgentStore } from "../runtime/agentStore";

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

const FALLBACK_PROMPTS = [
  "用通俗的例子解释一下 Go 的 context",
  "帮我制定一份高效的一周复习计划",
  "写一个支持并发限流的 TypeScript 异步队列",
  "整理今天需要推进的核心待办事项",
];

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.02,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.26, ease: EASE_OUT },
  },
};

export const WelcomeView: FC = () => {
  const profiles = useWebAgentStore((s) => s.profiles);
  const selectedProfile = useWebAgentStore((s) => s.selectedProfile);
  const sendMessage = useWebAgentStore((s) => s.sendMessage);

  const activeProfile =
    profiles.find((p) => p.name === selectedProfile) ?? profiles[0];

  const greeting =
    activeProfile?.welcome_message || "你好，有什么我可以帮你的？";
  const subtitle =
    activeProfile?.description || "直接输入问题，或从下方选一个话题开始。";
  const prompts =
    activeProfile?.suggested_prompts && activeProfile.suggested_prompts.length > 0
      ? activeProfile.suggested_prompts
      : FALLBACK_PROMPTS;

  return (
    <motion.section
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="mx-auto flex w-full max-w-[640px] flex-col items-start px-1 pt-12 pb-5"
      aria-label="欢迎页"
    >
      <motion.div
        variants={itemVariants}
        className="mb-4 inline-flex size-10 items-center justify-center rounded-[10px] bg-accent text-[19px] font-bold text-white"
        aria-hidden="true"
      >
        M
      </motion.div>
      <motion.h1
        variants={itemVariants}
        className="m-0 mb-2 text-[26px] leading-[1.3] font-semibold tracking-[-0.025em] text-ink"
      >
        {greeting}
      </motion.h1>
      <motion.p
        variants={itemVariants}
        className="m-0 mb-7 text-[15px] text-ink-muted"
      >
        {subtitle}
      </motion.p>

      <motion.div
        variants={containerVariants}
        className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2"
      >
        {prompts.map((prompt) => (
          <motion.button
            key={prompt}
            variants={itemVariants}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.985 }}
            transition={{ duration: 0.14, ease: EASE_OUT }}
            type="button"
            className="rounded-[11px] border border-line bg-elevated px-3.5 py-3 text-left text-[13.5px] leading-snug text-ink-secondary transition-colors hover:border-accent-line hover:bg-accent-soft hover:text-accent"
            onClick={() => void sendMessage(prompt)}
          >
            {prompt}
          </motion.button>
        ))}
      </motion.div>
    </motion.section>
  );
};
