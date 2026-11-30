// Порог подарка к заказу — без 'use client': его читают и серверные страницы (правила рулетки).
// Из модуля с 'use client' серверный компонент получил бы клиентскую ссылку, а не число.
// Зеркало api/src/lib/gift.ts (сверяет web/lib/gift.test.ts).
export const GIFT_THRESHOLD_RUB = 2900
