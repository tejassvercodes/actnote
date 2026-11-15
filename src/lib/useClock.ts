import { useEffect, useState } from 'react'
import { now } from './dates'

/** Current time, refreshed periodically and whenever the app comes back to the foreground. */
export function useClock(intervalMs = 20000): Date {
  const [time, setTime] = useState(now)
  useEffect(() => {
    const tick = () => setTime(now())
    const id = setInterval(tick, intervalMs)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('focus', tick)
    }
  }, [intervalMs])
  return time
}
