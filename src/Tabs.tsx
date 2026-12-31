import { useState, type ReactNode } from 'react'
export default function Tabs({ tabs }: { tabs: Record<string, ReactNode> }) {
  const names = Object.keys(tabs), [tab, setTab] = useState(names[0])
  return <>
    <nav className="flex flex-wrap gap-2 mb-5">{names.map(n => <button type="button" key={n} className="btn" aria-current={n === tab ? 'page' : undefined} style={{ borderWidth: n === tab ? 3 : 1 }} onClick={() => setTab(n)}>{n}</button>)}</nav>
    {tabs[tab]}
  </>
}
