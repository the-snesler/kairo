import '@tanstack/react-start/server-only'
import { randomUUID } from 'node:crypto'
import { count } from 'drizzle-orm'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { getRequestHeaders } from '@tanstack/react-start/server'
import { db, user } from '@kairo/db'
import * as schema from '@kairo/db/schema'

/**
 * DISABLE_AUTH=true skips Kairo's own login and treats every request as the owner.
 * Only use it when something in front of the app (e.g. a forward-auth proxy) already
 * restricts access; anyone who can reach the port gets full access.
 */
export const authDisabled = /^(1|true|yes|on)$/i.test(process.env.DISABLE_AUTH?.trim() ?? '')
if (authDisabled) console.warn('[kairo] DISABLE_AUTH is set: login is disabled and all requests act as the owner.')

export async function getAuthStatus() {
  if (authDisabled) return { needsSetup: false }
  const [result] = await db.select({ count: count() }).from(user)
  return { needsSetup: result.count === 0 }
}

type SessionUser = { id: string; name: string; email: string }

// Returns the single owner, creating a passwordless one on first use. The
// single-owner trigger guarantees this can never produce a second user.
async function ownerUser(): Promise<SessionUser> {
  const select = () => db.select({ id: user.id, name: user.name, email: user.email }).from(user).limit(1)
  const [existing] = await select()
  if (existing) return existing
  try {
    await db.insert(user).values({ id: randomUUID(), name: 'Owner', email: 'owner@localhost' })
  } catch {
    // Lost a race with another insert; the re-read below picks up the winner.
  }
  const [created] = await select()
  if (!created) throw new Error('Could not create the owner user')
  return created
}

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.APP_URL ?? 'http://localhost:3000',
  emailAndPassword: { enabled: true, minPasswordLength: 12 },
  databaseHooks: {
    user: {
      create: {
        before: async () => {
          if (!(await getAuthStatus()).needsSetup) {
            throw new APIError('FORBIDDEN', { message: 'Registration is closed' })
          }
        },
      },
    },
  },
  plugins: [tanstackStartCookies()],
})

export async function getSession(headers: Headers = getRequestHeaders()): Promise<{ user: SessionUser } | null> {
  if (authDisabled) return { user: await ownerUser() }
  return auth.api.getSession({ headers })
}

export async function requireUser(headers?: Headers) {
  const session = await getSession(headers)
  if (!session) throw new Response('Unauthorized', { status: 401 })
  return session.user
}

export async function bootstrapOwner(input: { name: string; email: string; password: string }) {
  if (!(await getAuthStatus()).needsSetup) {
    throw new APIError('FORBIDDEN', { message: 'Registration is closed' })
  }
  return auth.api.signUpEmail({ body: input })
}
