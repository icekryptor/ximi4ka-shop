import type { MailMessage } from './mailer.js'

// Письмо с кодом входа. Жалоба 04.12.2026: письма уходили в «Спам», хотя SPF, DKIM
// и DMARC проходят (проверено по заголовкам доставленного письма). Значит, дело в
// самом письме: голый HTML-фрагмент из трёх строк без указания отправителя и
// причины письма — типичный признак фишинга для фильтров. Здесь:
// - полноценный HTML-документ (lang, charset), текстовая часть повторяет HTML;
// - кто пишет и почему пришло письмо — в подвале;
// - Auto-Submitted (RFC 3834): транзакционное автописьмо, а не рассылка;
// - X-Entity-Ref-ID с id кода — Gmail не склеивает письма с одинаковой темой в
//   цепочку, где сверху виден старый код.
// Код — не в теме (глобальные ограничения §код в логах): тема может осесть в
// истории уведомлений почтового клиента.

export const LOGIN_CODE_SUBJECT = 'Код для входа на ximi4ka.ru'

export function loginCodeEmail(opts: {
  to: string
  code: string
  codeId: string
  ttlMinutes: number
  replyTo?: string | null
}): MailMessage {
  const { to, code, codeId, ttlMinutes } = opts
  const text = [
    `Ваш код для входа на ximi4ka.ru: ${code}`,
    '',
    `Введите его на странице входа. Код действует ${ttlMinutes} минут и подходит только для адреса ${to}.`,
    '',
    'Если вы не входили на сайт, просто удалите это письмо — без кода в аккаунт никто не войдёт.',
    '',
    '—',
    'Химичка — наборы для химических опытов',
    'https://ximi4ka.ru',
    'Письмо отправлено автоматически, потому что на сайте запросили вход с этим адресом.',
  ].join('\n')

  const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${LOGIN_CODE_SUBJECT}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px 28px">
<tr><td style="font-size:16px;line-height:24px">
<p style="margin:0 0 16px">Ваш код для входа на ximi4ka.ru:</p>
<p style="margin:0 0 16px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:8px">${code}</p>
<p style="margin:0 0 16px">Введите его на странице входа. Код действует ${ttlMinutes}&nbsp;минут и подходит только для адреса ${escapeHtml(to)}.</p>
<p style="margin:0;color:#52525b">Если вы не входили на сайт, просто удалите это письмо — без кода в аккаунт никто не войдёт.</p>
</td></tr>
</table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:18px;color:#71717a">Химичка — наборы для химических опытов · <a href="https://ximi4ka.ru" style="color:#71717a">ximi4ka.ru</a><br>Письмо отправлено автоматически, потому что на сайте запросили вход с этим адресом.</p>
</td></tr>
</table>
</body>
</html>`

  return {
    to,
    subject: LOGIN_CODE_SUBJECT,
    text,
    html,
    replyTo: opts.replyTo || undefined,
    headers: {
      'Auto-Submitted': 'auto-generated',
      'X-Auto-Response-Suppress': 'All',
      'X-Entity-Ref-ID': codeId,
    },
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  )
}
