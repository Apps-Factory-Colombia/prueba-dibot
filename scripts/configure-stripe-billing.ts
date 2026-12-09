import Stripe from 'stripe'
import { parse } from 'dotenv'
import { readFile, writeFile } from 'node:fs/promises'

const webhookUrl = 'https://sugar-daddy.dibot.co/api/webhooks/stripe'
const events: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]

async function envFile(path: string) {
  try { return { values: parse(await readFile(path, 'utf8')), raw: await readFile(path, 'utf8') } }
  catch { return { values: {} as Record<string, string>, raw: '' } }
}

async function saveValue(path: string, raw: string, name: string, value: string) {
  const line = `${name}=${value}`
  const matcher = new RegExp(`^${name}=.*$`, 'm')
  const updated = matcher.test(raw) ? raw.replace(matcher, line) : `${raw.trimEnd()}${raw.trim() ? '\n' : ''}${line}\n`
  await writeFile(path, updated, 'utf8')
}

async function ensureWebhook(stripe: Stripe, envPath: string, raw: string, values: Record<string, string>, mode: 'test' | 'live') {
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 })
  const current = endpoints.data.find((endpoint) => endpoint.url === webhookUrl && endpoint.status === 'enabled')
  if (current) {
    const enabled = new Set(current.enabled_events)
    const missing = events.filter((event) => !enabled.has(event))
    if (missing.length) await stripe.webhookEndpoints.update(current.id, { enabled_events: [...new Set([...current.enabled_events, ...missing])] as Stripe.WebhookEndpointCreateParams.EnabledEvent[] })
    if (!values.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')) throw new Error(`El endpoint ${mode} ya existe; falta STRIPE_WEBHOOK_SECRET en ${envPath}.`)
    return missing.length ? 'actualizado' : 'existente'
  }

  const endpoint = await stripe.webhookEndpoints.create({ url: webhookUrl, enabled_events: events, description: `Sugar ${mode} billing webhook` })
  if (!endpoint.secret?.startsWith('whsec_')) throw new Error(`Stripe no devolvió el secreto del webhook ${mode}.`)
  await saveValue(envPath, raw, 'STRIPE_WEBHOOK_SECRET', endpoint.secret)
  return 'creado'
}

async function ensurePortalConfiguration(stripe: Stripe, mode: 'test' | 'live') {
  const configs = await stripe.billingPortal.configurations.list({ active: true, limit: 100 })
  const existing = configs.data.find((config) => config.metadata?.app === 'sugar-daddy' && config.metadata?.purpose === 'subscription-management')
  const params: Stripe.BillingPortal.ConfigurationCreateParams = {
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: {
        enabled: true,
        mode: 'at_period_end',
        proration_behavior: 'none',
        cancellation_reason: { enabled: true, options: ['too_expensive', 'missing_features', 'unused', 'other'] },
      },
      subscription_update: { enabled: false },
    },
    metadata: { app: 'sugar-daddy', purpose: 'subscription-management', stripe_mode: mode },
  }
  if (existing) {
    await stripe.billingPortal.configurations.update(existing.id, params)
    return 'actualizado'
  }
  await stripe.billingPortal.configurations.create(params)
  return 'creado'
}

async function updateProduct(stripe: Stripe, productId: string, name: string, description: string, plan: string) {
  await stripe.products.update(productId, { name, description, metadata: { app: 'sugar-daddy', plan } })
}

async function ensure30DayPrice(stripe: Stripe, productId: string): Promise<string> {
  const prices = await stripe.prices.list({ product: productId, active: true, limit: 100 })
  const existing = prices.data.find((price) => price.currency === 'mxn' && price.unit_amount === 19900 && price.recurring?.interval === 'day' && price.recurring.interval_count === 30)
  if (existing) return existing.id
  const price = await stripe.prices.create({
    product: productId,
    currency: 'mxn',
    unit_amount: 19900,
    recurring: { interval: 'day', interval_count: 30 },
    nickname: 'Sugar Premium · 30 días',
    metadata: { app: 'sugar-daddy', plan: 'premium_gifts_199_mxn' },
  })
  return price.id
}

async function ensureWeeklyPrice(stripe: Stripe, productId: string): Promise<string> {
  const prices = await stripe.prices.list({ product: productId, active: true, limit: 100 })
  const existing = prices.data.find((price) => price.currency === 'mxn' && price.unit_amount === 4900 && !price.recurring)
  if (existing) return existing.id
  const price = await stripe.prices.create({
    product: productId,
    currency: 'mxn',
    unit_amount: 4900,
    nickname: 'Paquete semanal · 7 días',
    metadata: { app: 'sugar-daddy', plan: 'weekly_49_mxn' },
  })
  return price.id
}

async function configureMode(mode: 'test' | 'live') {
  const envPath = mode === 'test' ? '.env' : '.env.live'
  const { values, raw } = await envFile(envPath)
  const secret = values.STRIPE_SECRET_KEY ?? ''
  if (!secret.startsWith(mode === 'test' ? 'sk_test_' : 'sk_live_')) throw new Error(`Falta una clave Stripe ${mode} en ${envPath}.`)
  const stripe = new Stripe(secret)

  const products = await stripe.products.list({ active: true, limit: 100 })
  let premiumProduct = products.data.find((product) => product.metadata.app === 'sugar-daddy' && product.metadata.plan === 'premium_gifts_199_mxn')
  let weeklyProduct = products.data.find((product) => product.metadata.app === 'sugar-daddy' && product.metadata.plan === 'weekly_49_mxn')
  if (!premiumProduct) premiumProduct = await stripe.products.create({ name: 'Sugar Premium', metadata: { app: 'sugar-daddy', plan: 'premium_gifts_199_mxn' } })
  if (!weeklyProduct) weeklyProduct = await stripe.products.create({ name: 'Paquete semanal Sugar', metadata: { app: 'sugar-daddy', plan: 'weekly_49_mxn' } })
  const premiumProductId = premiumProduct.id
  const weeklyProductId = weeklyProduct.id
  await Promise.all([
    updateProduct(stripe, premiumProductId, 'Sugar Premium', 'Chat y perfiles ilimitados por 30 días, regalos y compartir o recibir WhatsApp y teléfono.', 'premium_gifts_199_mxn'),
    updateProduct(stripe, weeklyProductId, 'Paquete semanal Sugar', 'Chat ilimitado y acceso a todos los perfiles por 7 días. Pago único, no se renueva.', 'weekly_49_mxn'),
  ])
  const [premiumPriceId, weeklyPriceId] = await Promise.all([
    ensure30DayPrice(stripe, premiumProductId),
    ensureWeeklyPrice(stripe, weeklyProductId),
  ])
  const [portal, webhook] = await Promise.all([
    ensurePortalConfiguration(stripe, mode),
    ensureWebhook(stripe, envPath, raw, values, mode),
  ])
  console.log(`${mode}: Premium 30 días ${premiumPriceId}; Paquete semanal ${weeklyPriceId}; Billing Portal ${portal}; webhook ${webhook}.`)
  return { premiumPriceId, weeklyPriceId }
}

const test = await configureMode('test')
const live = await configureMode('live')
console.log(`PREMIUM_30_DAY_TEST_PRICE=${test.premiumPriceId}`)
console.log(`PREMIUM_30_DAY_LIVE_PRICE=${live.premiumPriceId}`)
console.log(`WEEKLY_TEST_PRICE=${test.weeklyPriceId}`)
console.log(`WEEKLY_LIVE_PRICE=${live.weeklyPriceId}`)
