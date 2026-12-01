import { Router } from 'express'
import { z } from 'zod'
import {
  DESIGN_REQUEST_AREAS,
  DESIGN_REQUEST_LIMITS,
  DESIGN_REQUEST_STATUSES,
} from '@ximi4ka-shop/shared/types/designRequest'
import type { DesignRequestDto } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import { DesignRequest } from '../../entities/DesignRequest.js'
import {
  designRequestCreatedCard,
  designRequestStatusCard,
  notifyDesignRequest,
} from '../../lib/designRequestNotify.js'
import { notFound } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { requireAdminAuth, requireCsrfToken, requireRole } from '../middleware/requireAdminAuth.js'

// Запросы на изменение дизайн-системы. Смотреть и создавать может любой
// вошедший (редактор тоже), решать — только администратор.
export const adminDesignRequestsRouter: Router = Router()

adminDesignRequestsRouter.use(requireAdminAuth)
adminDesignRequestsRouter.use(requireCsrfToken)

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null)

const CreateSchema = z.object({
  area: z.enum(DESIGN_REQUEST_AREAS),
  target: optionalText(DESIGN_REQUEST_LIMITS.target).default(null),
  title: z.string().trim().min(3).max(DESIGN_REQUEST_LIMITS.title),
  body: z.string().trim().min(10).max(DESIGN_REQUEST_LIMITS.body),
})

const UpdateSchema = z
  .object({
    status: z.enum(DESIGN_REQUEST_STATUSES).optional(),
    resolution: optionalText(DESIGN_REQUEST_LIMITS.resolution).optional(),
  })
  .refine((value) => value.status !== undefined || value.resolution !== undefined, {
    message: 'Нужен статус или комментарий',
  })

const ListQuerySchema = z.object({
  status: z.enum(DESIGN_REQUEST_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
})

const IdSchema = z.string().uuid()

function toDto(request: DesignRequest): DesignRequestDto {
  return {
    id: request.id,
    area: request.area,
    target: request.target,
    title: request.title,
    body: request.body,
    status: request.status,
    resolution: request.resolution,
    authorEmail: request.authorEmail,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
  }
}

// GET /api/admin/design-requests?status=new
adminDesignRequestsRouter.get('/', async (req, res, next) => {
  try {
    const { status, limit, offset } = ListQuerySchema.parse(req.query)
    const [items, total] = await AppDataSource.getRepository(DesignRequest).findAndCount({
      where: status ? { status } : {},
      order: { createdAt: 'DESC', id: 'ASC' },
      take: limit,
      skip: offset,
    })
    res.json({ data: items.map(toDto), pagination: { limit, offset, total } })
  } catch (err) {
    next(err)
  }
})

// Каждый запрос — сообщение в Telegram: угнанная сессия не должна залить чат и таблицу.
const createLimit = rateLimit({ limit: 30, windowMs: 60 * 60_000 })

// POST /api/admin/design-requests
adminDesignRequestsRouter.post('/', createLimit, async (req, res, next) => {
  try {
    const input = CreateSchema.parse(req.body)
    const repo = AppDataSource.getRepository(DesignRequest)
    const saved = await repo.save(
      repo.create({
        ...input,
        adminUserId: req.adminUser!.id,
        authorEmail: req.adminUser!.email,
      }),
    )
    notifyDesignRequest(designRequestCreatedCard(saved))
    res.status(201).json({ data: toDto(saved) })
  } catch (err) {
    next(err)
  }
})

// PATCH /api/admin/design-requests/:id — решение по запросу
adminDesignRequestsRouter.patch('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    const id = IdSchema.safeParse(req.params.id)
    if (!id.success) throw notFound('design_request_not_found', 'Запрос не найден')
    const patch = UpdateSchema.parse(req.body)
    const repo = AppDataSource.getRepository(DesignRequest)
    const request = await repo.findOneBy({ id: id.data })
    if (!request) throw notFound('design_request_not_found', 'Запрос не найден')
    const statusChanged = patch.status !== undefined && patch.status !== request.status
    if (patch.status !== undefined) request.status = patch.status
    if (patch.resolution !== undefined) request.resolution = patch.resolution
    const saved = await repo.save(request)
    if (statusChanged) notifyDesignRequest(designRequestStatusCard(saved))
    res.json({ data: toDto(saved) })
  } catch (err) {
    next(err)
  }
})
