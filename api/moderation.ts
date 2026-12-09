import { Buffer } from 'node:buffer'

export type PhotoModerationResult = {
  status: 'approved' | 'rejected' | 'review'
  provider: 'openai' | 'unconfigured' | 'error' | 'manual'
  reason: string | null
  payload: string | null
}

const moderationModel = () => process.env.OPENAI_MODERATION_MODEL?.trim() || 'omni-moderation-latest'

function compactPayload(value: unknown): string | null {
  try {
    const serialized = JSON.stringify(value)
    return serialized.length > 20_000 ? serialized.slice(0, 20_000) : serialized
  } catch {
    return null
  }
}

/** Clasifica una imagen desde el servidor. Nunca expone la clave al navegador. */
export async function moderateImage(body: ArrayBuffer, contentType: string): Promise<PhotoModerationResult> {
  const key = process.env.OPENAI_API_KEY?.trim()
  if (!key) return { status: 'review', provider: 'unconfigured', reason: 'La moderación automática no está configurada.', payload: null }

  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: moderationModel(),
        input: [{ type: 'image_url', image_url: { url: `data:${contentType};base64,${Buffer.from(body).toString('base64')}` } }],
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const payload = await response.json().catch(() => null) as { results?: Array<{ flagged?: boolean; categories?: Record<string, boolean>; category_scores?: Record<string, number> }> } | null
    if (!response.ok || !payload?.results?.[0]) return { status: 'review', provider: 'error', reason: 'OpenAI no pudo clasificar la imagen.', payload: compactPayload(payload) }
    const result = payload.results[0]
    const flagged = result.flagged === true
    return {
      status: flagged ? 'rejected' : 'approved',
      provider: 'openai',
      reason: flagged ? 'La imagen fue marcada por contenido no permitido.' : null,
      payload: compactPayload({ categories: result.categories, category_scores: result.category_scores }),
    }
  } catch {
    return { status: 'review', provider: 'error', reason: 'No se pudo completar la moderación automática.', payload: null }
  }
}
