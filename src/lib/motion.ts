export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;

export const SPRING_PILL = {
  type: "spring" as const,
  stiffness: 420,
  damping: 34,
  mass: 0.9,
};

export const SPRING_VINYL = {
  type: "spring" as const,
  stiffness: 260,
  damping: 26,
  mass: 1,
};

export const TRANSITION_NAV = {
  duration: 0.24,
  ease: MOTION_EASE,
};

export const TRANSITION_PAIR = {
  duration: 0.42,
  ease: MOTION_EASE,
};

export const TRANSITION_REVEAL = {
  duration: 0.55,
  ease: MOTION_EASE,
};
