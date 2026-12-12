// Says where a value came from. Text and an icon, never color alone.
export default function Origin({ from }) {
  if (from === 'ai') return <span className="badge badge-violet origin"><span aria-hidden="true">✦</span> AI suggestion</span>
  return <span className="badge badge-teal origin"><span aria-hidden="true">✎</span> From your input</span>
}
