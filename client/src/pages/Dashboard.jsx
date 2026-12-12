import Icon from '../components/Icon.jsx'
import RecentActivity from '../components/history/RecentActivity.jsx'

const RULES = [
  'It works only from the text you give it, and asks when something is missing.',
  'It never says a test passed or a bug is verified. It has not run anything.',
  'Your API key stays on the server and is never sent to the browser.',
  'Every answer shows its token use and an estimated cost.',
]

// The home page: what the app does, quick links, and a card for each feature.
export default function Dashboard({ features, onOpen, onViewActivity }) {
  return (
    <section className="page" aria-labelledby="dashboard-title">
      <div className="card welcome">
        <div className="welcome-intro">
          <span className="welcome-mark"><Icon name="logo" size={26} strokeWidth={2} /></span>
          <div>
            <h1 id="dashboard-title">Welcome to QA Copilot</h1>
            <p>
              Helps manual testers analyze requirements, write and review test cases, and draft bug reports.
              Claude drafts each result. You review it before you use it.
            </p>
          </div>
        </div>

        <div className="quick-start">
          <h2>Quick Start</h2>
          <div className="quick-start-buttons">
            {features.map((feature, index) => (
              <button
                key={feature.key}
                type="button"
                className={index === 0 ? 'btn btn-primary' : 'btn'}
                onClick={() => onOpen(feature.key)}
              >
                <Icon name={feature.icon} />
                {feature.action}
              </button>
            ))}
          </div>
        </div>
      </div>

      {onViewActivity && <RecentActivity onView={onViewActivity} onViewAll={() => onOpen('history')} />}

      <section className="section" aria-labelledby="tools-title">
        <h2 id="tools-title">AI Tools</h2>
        <div className="tool-grid">
          {features.map((feature, index) => (
            <article key={feature.key} className={`card tool-card tone-${feature.tone}`}>
              <div className="tool-card-head">
                <span className="tool-icon"><Icon name={feature.icon} size={22} /></span>
                <div>
                  <span className="tool-step">Step {index + 1}</span>
                  <h3>{feature.label}</h3>
                </div>
              </div>
              <p>{feature.description}</p>
              <button type="button" className="btn btn-tone" onClick={() => onOpen(feature.key)}>
                {feature.action}
                <Icon name="arrow" size={16} />
              </button>
            </article>
          ))}
        </div>
      </section>

      <section className="card section" aria-labelledby="rules-title">
        <h2 id="rules-title" className="card-title">Rules the assistant follows</h2>
        <ul className="rules">
          {RULES.map((rule) => (
            <li key={rule}><Icon name="reviewer" size={16} />{rule}</li>
          ))}
        </ul>
      </section>
    </section>
  )
}
