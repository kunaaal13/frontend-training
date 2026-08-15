/**
 * Scratch playground.
 *
 * Use this when a problem needs a real browser: DOM traversal, event
 * delegation, React render/effect timing, system-design widgets.
 *
 * Run with `npm run dev`. Import whatever you are working on from
 * `@modules/<module>/solutions/<file>` and drive it here.
 */
export function App() {
  return (
    <main>
      <h1>Frontend Training Playground</h1>
      <p>
        Scratch surface for anything that needs a real browser. Logic-only work
        belongs in <code>modules/&lt;module&gt;/tests</code> — run{' '}
        <code>npm run test:watch</code>.
      </p>
      <div className="panel">
        <p>Nothing mounted yet. Import a solution here and drive it.</p>
      </div>
    </main>
  )
}
