import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: async ({ request }) => handle(request),
      POST: async ({ request }) => handle(request),
    },
  },
})

// With DISABLE_AUTH the upstream proxy owns authentication, so Kairo's own
// sign-in/sign-up endpoints are switched off entirely.
async function handle(request: Request) {
  const { auth, authDisabled } = await import('../../../server/auth')
  if (authDisabled) return new Response('Not found', { status: 404 })
  return auth.handler(request)
}
