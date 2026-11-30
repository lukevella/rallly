"use client";

import React from "react";

export function useCooldown(initialSeconds: number) {
  const [secondsLeft, setSecondsLeft] = React.useState(initialSeconds);

  React.useEffect(() => {
    if (secondsLeft <= 0) {
      return;
    }
    const timeout = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timeout);
  }, [secondsLeft]);

  return {
    secondsLeft,
    restart: () => setSecondsLeft(initialSeconds),
  };
}
