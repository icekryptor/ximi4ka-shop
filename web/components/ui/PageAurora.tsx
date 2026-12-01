// Флюидный фон страницы: слой на весь экран под содержимым (эффекты x-aurora
// из design-tokens). В общем каркасе витрины рисуется в фирменных цветах;
// страница товара кладёт поверх свой — в цветах схемы набора.
export function PageAurora() {
  return <div aria-hidden="true" data-testid="page-aurora" className="x-aurora x-page-aurora" />
}
