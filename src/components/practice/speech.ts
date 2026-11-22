"use client";
import { useEffect, useState } from "react";

/** Browser text-to-speech (en-US). `supported` is false on the server and in browsers without it, so buttons can hide. */
export function useSpeech() {
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined"), []);
  const speak = (text: string) => {
    if (!supported || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US"; u.rate = 0.9;
    window.speechSynthesis.speak(u);
  };
  return { supported, speak };
}
