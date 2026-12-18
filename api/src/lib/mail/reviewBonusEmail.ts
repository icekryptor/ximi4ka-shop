import { escapeHtml } from '../notifications/format.js'
import type { MailMessage } from './mailer.js'

// Письма о решении по заявке на бонус за отзыв в Яндексе (спека 2026-12-09, «Письмо
// покупателю»). Тексты утверждены владельцем; бонус — за честный отзыв, поэтому ни
// слова об оценке. Вёрстка — как у письма с кодом входа (loginCodeEmail.ts): полный
// HTML-документ, текстовая часть повторяет его, Auto-Submitted — транзакционное письмо.

const FOOTER_TEXT = [
  '—',
  'Химичка — наборы для химических опытов',
  'https://ximi4ka.ru',
  'Письмо отправлено автоматически: вы подали заявку на бонус за отзыв в личном кабинете.',
]

function layout(subject: string, paragraphs: string[]): string {
  const body = paragraphs
    .map((p, i) => `<p style="margin:${i === paragraphs.length - 1 ? '0' : '0 0 16px'}">${p}</p>`)
    .join('\n')
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px 28px">
<tr><td style="font-size:16px;line-height:24px">
${body}
</td></tr>
</table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:18px;color:#71717a">Химичка — наборы для химических опытов · <a href="https://ximi4ka.ru" style="color:#71717a">ximi4ka.ru</a><br>Письмо отправлено автоматически: вы подали заявку на бонус за отзыв в личном кабинете.</p>
</td></tr>
</table>
</body>
</html>`
}

function link(url: string): string {
  const safe = escapeHtml(url)
  return `<a href="${safe}" style="color:#7c3aed">${safe}</a>`
}

const HEADERS = { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' }

export function reviewBonusApprovedEmail(input: {
  to: string
  webOrigin: string
  coins: number
  balance: number
}): MailMessage {
  const { to, webOrigin, coins, balance } = input
  const subject = `${coins} химикоинов за отзыв начислены`
  const account = `${webOrigin}/account`
  const thanks = `Спасибо за отзыв о Химичке в Яндексе! Мы начислили ${coins} химикоинов, на балансе сейчас ${balance}.`
  const balanceNote = 'Баланс и историю операций видно в личном кабинете:'
  return {
    to,
    subject,
    text: [thanks, `${balanceNote} ${account}`, '', ...FOOTER_TEXT].join('\n'),
    html: layout(subject, [escapeHtml(thanks), `${escapeHtml(balanceNote)} ${link(account)}`]),
    headers: HEADERS,
  }
}

export function reviewBonusRejectedEmail(input: {
  to: string
  webOrigin: string
  reason: string | null
}): MailMessage {
  const { to, webOrigin, reason } = input
  const subject = 'Не нашли ваш отзыв в Яндексе'
  const account = `${webOrigin}/account`
  const intro = 'Мы не нашли ваш отзыв о Химичке в Яндексе, поэтому пока не начислили химикоины.'
  const fix = 'Если отзыв уже опубликован, поправьте заявку в личном кабинете:'
  const reasonLine = reason ? `Причина: ${reason}` : null
  const text = [intro]
  const html = [escapeHtml(intro)]
  if (reasonLine) {
    text.push(reasonLine)
    html.push(escapeHtml(reasonLine))
  }
  text.push(`${fix} ${account}`, '', ...FOOTER_TEXT)
  html.push(`${escapeHtml(fix)} ${link(account)}`)
  return { to, subject, text: text.join('\n'), html: layout(subject, html), headers: HEADERS }
}
