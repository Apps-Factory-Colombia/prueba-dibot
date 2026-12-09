import { Heart } from 'lucide-react'

export function SugarLoader({ compact = false }: { compact?: boolean }) {
  return <span className={`sugar-loader${compact ? ' sugar-loader--compact' : ''}`} aria-hidden="true">
    <span className="sugar-loader__halo" />
    <span className="sugar-loader__card sugar-loader__card--back" />
    <span className="sugar-loader__card sugar-loader__card--front">
      <span className="sugar-loader__avatar" />
      <span className="sugar-loader__details" />
    </span>
    <span className="sugar-loader__spark" />
    <span className="sugar-loader__heart"><Heart size={compact ? 12 : 17} fill="currentColor" strokeWidth={1.5} /></span>
  </span>
}
