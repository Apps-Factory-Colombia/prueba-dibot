/** Motivos de denuncia. Deben coincidir con `safetyReasons` en api/safety.ts. */
export const safetyReasonOptions: Array<{ value: string; label: string; childSafety: boolean; generalOnly?: boolean }> = [
  { value: 'child_sexual_abuse', label: 'Explotación o abuso sexual infantil (EASI)', childSafety: true },
  { value: 'underage', label: 'Posible persona menor de 18 años', childSafety: true },
  { value: 'sexual_content', label: 'Contenido sexual o desnudez', childSafety: false },
  { value: 'harassment', label: 'Acoso, amenazas o intimidación', childSafety: false },
  { value: 'solicitation', label: 'Ofrece o pide dinero o servicios sexuales', childSafety: false },
  { value: 'fake_profile', label: 'Perfil falso o suplantación', childSafety: false },
  { value: 'scam', label: 'Estafa o fraude', childSafety: false },
  { value: 'violence', label: 'Violencia, odio o contenido peligroso', childSafety: false },
  { value: 'technical', label: 'Problema técnico de la app', childSafety: false, generalOnly: true },
  { value: 'other', label: 'Otro motivo', childSafety: false },
]

export const safetyReasonLabels: Record<string, string> = Object.fromEntries(safetyReasonOptions.map((option) => [option.value, option.label]))

export const childSafetyStandardsPath = '/child-safety'
