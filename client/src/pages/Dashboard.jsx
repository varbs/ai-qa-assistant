// The home page: what the app does, and a card for each feature.
export default function Dashboard({ features, onOpen }) {
  return (
    <section className="page">
      <h1>AI QA Assistant</h1>
      <p className="hint">
        Helps manual testers analyze requirements, write and review test cases, and draft bug reports.
        Claude drafts each result. You review it before you use it.
      </p>

      <div className="feature-grid">
        {features.map((feature, index) => (
          <article key={feature.key} className="feature-card">
            <span className="feature-step">Step {index + 1}</span>
            <h2>{feature.label}</h2>
            <p>{feature.description}</p>
            <button type="button" onClick={() => onOpen(feature.key)}>Open {feature.label}</button>
          </article>
        ))}
      </div>

      <h2>Rules the assistant follows</h2>
      <ul className="rules">
        <li>It works only from the text you give it, and asks when something is missing.</li>
        <li>It never says a test passed or a bug is verified. It has not run anything.</li>
        <li>Your API key stays on the server and is never sent to the browser.</li>
        <li>Every answer shows its token use and an estimated cost.</li>
      </ul>
    </section>
  )
}
