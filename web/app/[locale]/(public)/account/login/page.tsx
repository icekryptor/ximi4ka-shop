import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { fetchAuthConfigServer, fetchCurrentCustomer } from '@/lib/accountServer'
import { safeNext } from '@/lib/safeNext'
import { ssoClientLabel } from '@/lib/ssoClient'
import { LoginPanel } from '../_components/LoginPanel'

export const metadata: Metadata = {
  title: 'Вход в личный кабинет — Химичка',
  robots: { index: false, follow: false },
}

export default async function AccountLoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const next = safeNext((await searchParams).next)
  const current = await fetchCurrentCustomer()
  // Аккаунт из чекаута с неподтверждённой почтой сюда присылает вход на платформу
  // (api/routes/account/sso.ts) и плашка в кабинете: показываем форму кода, а не редирект.
  const pendingEmail = current && !current.emailVerified ? current.email : null
  if (current && !pendingEmail) redirect(next)
  const config = await fetchAuthConfigServer()
  const ssoClient = ssoClientLabel(next)
  return (
    <section className="px-6 py-16 min-h-[80vh]">
      <div className="max-w-[480px] mx-auto">
        <h1 className="font-lj-display text-[clamp(2.25rem,5vw,3.5rem)] leading-[0.95] tracking-[-0.045em] mb-10 text-[var(--color-lj-ink)] font-bold">
          {ssoClient ? `Вход в ${ssoClient}` : 'Вход в личный кабинет'}
        </h1>
        {ssoClient && (
          <p className="-mt-6 mb-10 opacity-70">
            Один аккаунт ximi4ka для магазина и {ssoClient}. После входа вернём вас обратно.
          </p>
        )}
        <LoginPanel next={next} config={config} pendingEmail={pendingEmail} />
      </div>
    </section>
  )
}
