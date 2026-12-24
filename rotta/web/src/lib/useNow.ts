import { useEffect, useState } from 'react';

/** Часовникът на таблото: закъсненията се преизчисляват всяка минута, без нова заявка. */
export function useNow(stepMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}
