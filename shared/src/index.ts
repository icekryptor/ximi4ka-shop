export type {
  OrderDto,
  OrderItem,
  OrderItemSnapshot,
  OrderStatus,
  OrderStatusHistoryEntry,
  OrderSource,
  PaymentProvider,
  CheckoutPaymentMethod,
  PublicYandexPay,
  PublicCloudPayments,
  DeliveryAddress,
  DeliveryMethod,
  OrderDeliveryMethod,
  CheckoutDelivery,
  CheckoutRequest,
  CheckoutResponse,
  CheckoutAccountOutcome,
  AttributionTouch,
  MetrikaConversionDto,
  OrderAttribution,
  PublicOrderShipment,
  PublicOrderStatus,
} from './types/order.js'

export type { CoinTransactionKind, PublicCoins } from './types/coins.js'

export type {
  NotificationChannel,
  OrderEventKey,
  OrderNotificationDto,
} from './types/notifications.js'

export type { MaterialLeadRequest, MaterialLeadSource } from './types/materialLead.js'
export type {
  DesignRequestArea,
  DesignRequestDto,
  DesignRequestInput,
  DesignRequestStatus,
  DesignRequestUpdate,
} from './types/designRequest.js'

export type { AccountMaterial, MaterialKind, PublicOrderMaterial } from './types/materials.js'

export type { CdekShipmentDto, CdekShipmentState, CdekTrackingState } from './types/cdek.js'

export type { Product, ProductImage, ProductShippingUnit, StockStatus } from './types/product.js'

export type {
  CdekCity,
  CdekCityPoints,
  CdekPoint,
  DeliveryDestination,
  DeliveryQuote,
  QuoteDestination,
  ShippingBox,
  ShippingPackage,
} from './types/shipping.js'

export type { ProductCategory } from './types/category.js'

export type { Page } from './types/page.js'

export type { BlogPost } from './types/blogPost.js'

export type { SearchResult, SearchProductResult, SearchPostResult } from './types/search.js'

export type {
  AuthConfig,
  CustomerProfile,
  LastDelivery,
  AccountOrderSummary,
  AccountOrdersPage,
  AccountCoinTransaction,
  AccountCoins,
  AdminCustomerListItem,
  AdminCustomersPage,
  AdminCoinTransaction,
  AdminCustomerDetail,
  TelegramLoginStart,
  TelegramLoginPoll,
} from './types/account.js'

export type {
  Block,
  BlockType,
  ParagraphBlock,
  ImageBlock,
  GalleryBlock,
  LayoutBlock,
  LayoutVariant,
  CtaBlock,
  VideoBlock,
  VideoProvider,
  FaqBlock,
  FaqItem,
  ProductGridBlock,
} from './types/blocks.js'
// Note: isBlock (runtime export) is NOT re-exported here because shared/ emits no
// JS (noEmit: true). Next.js's bundler can't resolve runtime re-exports from a
// TS-only source. Consumers should import it directly:
//   import { isBlock } from '@ximi4ka-shop/shared/types/blocks'

export type { AnalyticsEventType, StatsTotals, StatsDay, StatsResponse } from './types/analytics.js'
export type {
  SyncSource,
  SyncRunStatus,
  SyncRunInfo,
  TrafficStatus,
  TrafficSourceTotal,
  SearchEngineTotal,
  TrafficWeek,
  TrafficSourcesResponse,
} from './types/traffic.js'
export type { CisCountry, CisDeliveryDestination } from './types/cis.js'
