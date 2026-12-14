import { Link } from 'react-router-dom'
import { wrappedYearFor } from './wrapped'
import './wrapped.css'

/** Shown on the workout home screen during the last three weeks of the year. */
export function WrappedTeaser() {
  const year = wrappedYearFor()
  if (year == null) return null
  return (
    <Link to={`/wrapped?year=${year}`} className="wrapped-teaser">
      <span className="wt-year">{year}</span>
      <span>
        <strong>Your Wrapped is ready</strong>
        <small>Relive your year in training</small>
      </span>
      <span className="wt-go" aria-hidden="true">
        ▶
      </span>
    </Link>
  )
}
