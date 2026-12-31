import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { db } from './lib'

export function useLive(key: string, tables: string[]) {
  const qc = useQueryClient()
  useEffect(() => {
    const channel = db.channel(`${key}-${Math.random()}`)
    tables.forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => qc.invalidateQueries({ queryKey: [key] })))
    channel.subscribe()
    return () => { db.removeChannel(channel) }
  }, [key])
}

let audio: AudioContext | null = null
export function beep() {
  if (!audio) return
  const o = audio.createOscillator()
  o.frequency.value = 880; o.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.4)
}
export async function enableSound() { audio ??= new AudioContext(); await audio.resume(); beep() }
