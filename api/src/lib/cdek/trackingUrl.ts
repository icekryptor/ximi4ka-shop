// Страница отслеживания посылки на сайте СДЭК — для покупателя (страница
// заказа, кабинет, письмо с треком).
export function cdekTrackingUrl(cdekNumber: string): string {
  return `https://www.cdek.ru/ru/tracking?order_id=${encodeURIComponent(cdekNumber)}`
}
