import { expect, type Page, test } from '@playwright/test'

async function signIn(page: Page, user: string) {
  console.log('Starting login for', user)
  await page.locator('#oidc-login-button').click()
  await page.locator('#username-textfield').fill(user)
  await page.locator('#password-textfield').fill('testpassword')
  await page.locator('#sign-in-button').click()
}

async function profile(page: Page) {
  await page.waitForURL('https://localhost/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('#Shell')).toBeVisible({ timeout: 15000 })
  return page.evaluate(async () => {
    const session = await fetch('/auth/oidc/session', { method: 'POST' })
    if (!session.ok) throw Error('Missing session')
    const { jwt, authId } = await session.json()
    const query = '{ profiles { authId } }'
    const result = await fetch('/v1/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + jwt,
      },
      body: JSON.stringify({ query }),
    })
    const { data } = await result.json()
    return {
      authId,
      rows: data.profiles,
      cached: localStorage.getItem('profile'),
      jwtStored: localStorage.getItem('JWT'),
    }
  })
}

test('same browser sees only the current profile across login, logout and reload', async ({
  page,
  context,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await signIn(page, 'testuser')
  const first = await profile(page)
  expect(first.authId).toMatch(/^oidc:/)
  expect(first.rows).toEqual([{ authId: first.authId }])
  await page.reload({ waitUntil: 'domcontentloaded' })
  expect((await profile(page)).authId).toBe(first.authId)
  await page.locator('#openMenu').click()
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page.locator('#logout').click(),
  ])
  await expect(page.locator('#oidc-login-button')).toBeVisible()
  expect(
    (
      await page.request.post('/auth/oidc/session', {
        headers: { Origin: 'https://localhost' },
      })
    ).status()
  ).toBe(401)
  await context.clearCookies()
  await signIn(page, 'seconduser')
  const second = await profile(page)
  expect(second.authId).not.toBe(first.authId)
  expect(second.rows).toEqual([{ authId: second.authId }])
  expect(second.cached).toBeNull()
  expect(second.jwtStored).toBeNull()
})

test('legacy endpoints stay disabled', async ({ request }) => {
  for (const path of ['/auth/login', '/auth/graphql'])
    expect((await request.post(path)).status()).toBe(404)
})
