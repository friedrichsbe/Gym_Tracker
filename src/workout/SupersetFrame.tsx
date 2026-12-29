import type { ReactNode } from 'react'
import { supersetLabel } from './supersets'

/**
 * Cohesive container for exercises done as a superset: one surface with a subtle violet left rail,
 * a calm single-row header (label + optional round meta + menu) and hairline dividers between members.
 */
export function SupersetFrame(props: { size: number; meta?: string; menu?: ReactNode; children: ReactNode }) {
  const label = supersetLabel(props.size)
  return (
    <div className="superset" role="group" aria-label={`${label} of ${props.size} exercises`}>
      <div className="superset-head">
        <span className="superset-title">
          <i className="superset-dot" aria-hidden="true" />
          <span>{label}</span>
        </span>
        {props.meta && <span className="superset-meta num">{props.meta}</span>}
        {props.menu && <span className="superset-menu">{props.menu}</span>}
      </div>
      <div className="superset-body">{props.children}</div>
    </div>
  )
}
