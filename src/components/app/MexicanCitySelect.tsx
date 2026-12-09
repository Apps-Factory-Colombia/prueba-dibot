import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, MapPin, Plus, Search } from 'lucide-react'
import { apiRequest } from '../../lib/api'
import { SugarLoader } from './SugarLoader'

type MexicanCityOption = { value: string; name: string; state: string }

export function MexicanCitySelect({ value, onChange, disabled = false }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const id = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<MexicanCityOption[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const normalizedQuery = query.trim()
    if (!open) {
      setOptions([])
      setLoading(false)
      return
    }
    const controller = new AbortController()
    const loadCities = () => {
      setLoading(true)
      const path = normalizedQuery.length < 2 ? '/api/meta/mexican-cities' : `/api/meta/mexican-cities?q=${encodeURIComponent(normalizedQuery)}`
      apiRequest<{ data: MexicanCityOption[] }>(path, { signal: controller.signal })
        .then((response) => setOptions(response.data))
        .catch(() => { if (!controller.signal.aborted) setOptions([]) })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }
    const timeout = normalizedQuery.length < 2 ? undefined : window.setTimeout(loadCities, 180)
    if (timeout === undefined) loadCities()
    return () => { if (timeout !== undefined) window.clearTimeout(timeout); controller.abort() }
  }, [open, query])

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [open])

  const close = () => {
    setOpen(false)
    setQuery('')
    window.setTimeout(() => triggerRef.current?.focus(), 0)
  }
  const choose = (option: MexicanCityOption) => {
    onChange(option.value)
    close()
  }
  // Si la ciudad no aparece, la persona puede agregarla tal como la escribe.
  const typed = query.replace(/\s+/g, ' ').trim()
  const normalizeText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const exactMatch = options.some((option) => normalizeText(option.name) === normalizeText(typed) || normalizeText(option.value) === normalizeText(typed))
  const canAddCustom = typed.length >= 2 && typed.length <= 80 && !loading && !exactMatch
  const chooseCustom = () => { onChange(typed); close() }

  return <div ref={rootRef} className="mexican-city-select">
    <button ref={triggerRef} type="button" className={`text-input mexican-city-select__trigger${value ? '' : ' is-placeholder'}${open ? ' is-open' : ''}`} aria-label="Ciudad en México" aria-haspopup="listbox" aria-expanded={open} aria-controls={id} disabled={disabled} onClick={() => setOpen((current) => !current)}>
      <span>{value || 'Selecciona tu ciudad'}</span><ChevronDown size={17} aria-hidden="true" />
    </button>
    {open && <div className="mexican-city-select__popup">
      {query.trim().length < 2 && <p className="mexican-city-select__heading">Ciudades populares</p>}
      {query.trim().length >= 2 && <p className="mexican-city-select__heading">Ciudades y estados de México</p>}
      <div className="mexican-city-select__results" id={id} role="listbox" aria-label="Ciudades de México">
        {loading ? <span className="mexican-city-select__loading" role="status" aria-label="Buscando ciudades"><SugarLoader compact /></span>
          : options.length ? options.map((option) => <button type="button" role="option" aria-selected={value === option.value} className="mexican-city-select__option" key={option.value} onClick={() => choose(option)}><MapPin size={15} /><span><b>{option.name}</b><small>{option.state}</small></span>{value === option.value && <span className="mexican-city-select__check" aria-hidden="true">✓</span>}</button>)
            : !canAddCustom && <p className="mexican-city-select__message">Escribe tu ciudad, municipio o localidad.</p>}
        {canAddCustom && <button type="button" className="mexican-city-select__option mexican-city-select__option--custom" onClick={chooseCustom}><Plus size={15} /><span><b>Usar «{typed}»</b><small>{options.length ? '¿No está en la lista? Agrégala así' : 'No está en la lista: se agregará tal como la escribiste'}</small></span></button>}
      </div>
      <label className="mexican-city-select__search"><Search size={16} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Busca o escribe tu ciudad" aria-label="Buscar otra ciudad en México" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); close() }
        if (event.key === 'Enter' && !loading) {
          event.preventDefault()
          if (options.length && (exactMatch || !canAddCustom)) choose(options[0])
          else if (canAddCustom) chooseCustom()
        }
      }} /></label>
    </div>}
  </div>
}
