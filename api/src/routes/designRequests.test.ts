import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { createApp } from '../app.js'
import { authHeaders, loginAsAdmin, loginAsEditor, type AdminAuth } from './testUtils.js'

const sendMessage = vi.hoisted(() => vi.fn<(html: string) => Promise<number>>())
// Настоящий бот в тестах не создаётся: с локальными TELEGRAM_* ушло бы сообщение.
vi.mock('../lib/telegram/bot.js', () => ({
  TelegramBot: class {
    static fromEnv() {
      return null
    }
    sendMessage = sendMessage
  },
}))

const valid = {
  area: 'backgrounds',
  target: 'x-fluid-plasma',
  title: 'Плазма слишком тёмная',
  body: 'На схеме «Мини» ядро сливается с основой, текст в стекле плохо читается.',
}

describe('Admin design requests', () => {
  let app: ReturnType<typeof createApp>
  let auth: AdminAuth

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE design_requests, admin_sessions, admin_users RESTART IDENTITY CASCADE',
    )
    sendMessage.mockReset()
    sendMessage.mockResolvedValue(1)
    process.env.TELEGRAM_BOT_TOKEN = 'test-token'
    process.env.DESIGN_REQUESTS_TELEGRAM_CHAT_ID = '-100500'
    auth = await loginAsAdmin(app)
  })

  it('требует входа и CSRF', async () => {
    expect((await request(app).get('/api/admin/design-requests')).status).toBe(401)
    const noCsrf = await request(app)
      .post('/api/admin/design-requests')
      .set('Cookie', `${auth.sessionCookie}; ${auth.csrfCookie}`)
      .send(valid)
    expect(noCsrf.status).toBe(403)
  })

  it('создаёт запрос от имени вошедшего и шлёт карточку в Telegram', async () => {
    const res = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send(valid)
    expect(res.status).toBe(201)
    expect(res.body.data).toMatchObject({ ...valid, status: 'new', resolution: null })
    expect(res.body.data.authorEmail).toContain('@')

    expect(sendMessage).toHaveBeenCalledTimes(1)
    const card = sendMessage.mock.calls[0][0]
    expect(card).toContain('Плазма слишком тёмная')
    expect(card).toContain('<code>x-fluid-plasma</code>')
    expect(card).toContain('Флюидные фоны')

    const list = await request(app).get('/api/admin/design-requests').set(authHeaders(auth))
    expect(list.body.pagination.total).toBe(1)
    expect(list.body.data[0].id).toBe(res.body.data.id)
  })

  it('экранирует разметку в карточке', async () => {
    await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send({ ...valid, title: 'Кнопка <b>жирная</b> & блик', target: null })
    const card = sendMessage.mock.calls[0][0]
    expect(card).toContain('Кнопка &lt;b&gt;жирная&lt;/b&gt; &amp; блик')
    expect(card).not.toContain('Что менять')
  })

  it('сохраняет запрос, когда чат не настроен или Telegram упал', async () => {
    delete process.env.DESIGN_REQUESTS_TELEGRAM_CHAT_ID
    const silent = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send(valid)
    expect(silent.status).toBe(201)
    expect(sendMessage).not.toHaveBeenCalled()

    process.env.DESIGN_REQUESTS_TELEGRAM_CHAT_ID = '-100500'
    sendMessage.mockRejectedValue(new Error('telegram down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failed = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send(valid)
    expect(failed.status).toBe(201)
    await vi.waitFor(() => expect(warn).toHaveBeenCalled())
    warn.mockRestore()
  })

  it('отклоняет пустой и неизвестный ввод', async () => {
    for (const bad of [
      { ...valid, area: 'nope' },
      { ...valid, title: 'а' },
      { ...valid, body: 'коротко' },
    ]) {
      const res = await request(app)
        .post('/api/admin/design-requests')
        .set(authHeaders(auth))
        .send(bad)
      expect(res.status).toBe(400)
    }
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('администратор меняет статус, уведомление — только при смене', async () => {
    const created = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send(valid)
    const id = created.body.data.id
    sendMessage.mockClear()

    const accepted = await request(app)
      .patch(`/api/admin/design-requests/${id}`)
      .set(authHeaders(auth))
      .send({ status: 'accepted', resolution: 'Возьму в следующий PR' })
    expect(accepted.status).toBe(200)
    expect(accepted.body.data).toMatchObject({
      status: 'accepted',
      resolution: 'Возьму в следующий PR',
    })
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendMessage.mock.calls[0][0]).toContain('принят')

    const note = await request(app)
      .patch(`/api/admin/design-requests/${id}`)
      .set(authHeaders(auth))
      .send({ resolution: 'Уточнение' })
    expect(note.body.data).toMatchObject({ status: 'accepted', resolution: 'Уточнение' })
    expect(sendMessage).toHaveBeenCalledTimes(1)

    const filtered = await request(app)
      .get('/api/admin/design-requests?status=new')
      .set(authHeaders(auth))
    expect(filtered.body.pagination.total).toBe(0)
  })

  it('404 на чужой id и 400 на пустую правку', async () => {
    const missing = await request(app)
      .patch('/api/admin/design-requests/00000000-0000-4000-8000-000000000000')
      .set(authHeaders(auth))
      .send({ status: 'done' })
    expect(missing.status).toBe(404)
    const garbage = await request(app)
      .patch('/api/admin/design-requests/not-a-uuid')
      .set(authHeaders(auth))
      .send({ status: 'done' })
    expect(garbage.status).toBe(404)
    const created = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(auth))
      .send(valid)
    const empty = await request(app)
      .patch(`/api/admin/design-requests/${created.body.data.id}`)
      .set(authHeaders(auth))
      .send({})
    expect(empty.status).toBe(400)
  })

  it('редактор создаёт и видит запросы, но не решает', async () => {
    const editor = await loginAsEditor(app)
    const created = await request(app)
      .post('/api/admin/design-requests')
      .set(authHeaders(editor))
      .send(valid)
    expect(created.status).toBe(201)
    expect(
      (await request(app).get('/api/admin/design-requests').set(authHeaders(editor))).status,
    ).toBe(200)
    const patch = await request(app)
      .patch(`/api/admin/design-requests/${created.body.data.id}`)
      .set(authHeaders(editor))
      .send({ status: 'done' })
    expect(patch.status).toBe(403)
  })

  // Последним: ограничитель один на модуль и после срабатывания держит час.
  it('после 30 запросов в час с одного адреса отвечает 429', async () => {
    let last = 201
    for (let i = 0; i < 40 && last === 201; i += 1) {
      last = (
        await request(app).post('/api/admin/design-requests').set(authHeaders(auth)).send(valid)
      ).status
    }
    expect(last).toBe(429)
  })
})
