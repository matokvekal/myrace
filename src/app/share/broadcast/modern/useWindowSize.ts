import { useEffect, useState } from "react";

const read = () => ({ w: window.innerWidth || 1920, h: window.innerHeight || 1080 });

/** The actual viewport (follows rotation, full screen and browser chrome changes). */
export function useWindowSize(): { w: number; h: number } {
  const [size, setSize] = useState(read);
  useEffect(() => {
    const on = () => setSize((s) => (s.w === window.innerWidth && s.h === window.innerHeight ? s : read()));
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}
