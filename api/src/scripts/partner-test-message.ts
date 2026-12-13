// Пробное сообщение в Telegram-группу партнёра по его промокоду — проверить, что
// бот в группе и формат дошёл. БД не трогает, данных покупателей не содержит.
// Локально:
//   npm run partner:test-message -w api -- MarkovO
// В контейнере:
//   docker compose exec ximishop-api node api/dist/scripts/partner-test-message.js MarkovO
import 'dotenv/config'
import { TelegramBot } from '../lib/telegram/bot.js'
import { partnerChatFor, partnerTestText } from '../lib/partners/telegram.js'

async function main() {
  const code = process.argv[2] ?? ''
  const chat = partnerChatFor(code)
  if (!chat) throw new Error(`у кода "${code}" нет Telegram-группы партнёра`)
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN не задан')
  const messageId = await new TelegramBot({ token, chatId: chat.chatId }).sendMessage(
    partnerTestText(chat, new Date()),
  )
  console.log(`тест ${chat.displayCode} → чат ${chat.chatId}, сообщение ${messageId}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
