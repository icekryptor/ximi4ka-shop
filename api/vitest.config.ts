import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Tests share a single Postgres database; running files in parallel causes
    // TRUNCATE from one suite to wipe rows mid-test in another. Serialize.
    fileParallelism: false,
    // Creates the isolated test database (TEST_DATABASE_URL, default
    // ximi4ka_shop_test) and runs migrations. Tests never touch DATABASE_URL.
    globalSetup: ['src/test/globalSetup.ts'],
    // Все запросы тестов идут с одного IP: лимиты входа, заказа и смены пароля в проде
    // (10, 20 и 5) их бы заблокировали. 1000 — потолок envLimit в app.ts. Тесты самих лимитов ставят низкие значения
    // через vi.stubEnv (см. routes/abuse-protection.test.ts).
    // ALTCHA_COST=1: задача входа по почте решается в тестах мгновенно (в проде 1000).
    env: {
      LOGIN_RATE_LIMIT: '1000',
      CHECKOUT_RATE_LIMIT: '1000',
      PASSWORD_RATE_LIMIT: '1000',
      ALTCHA_COST: '1',
      // Предзаказ включается по календарю: цены в тестах не должны зависеть от даты запуска.
      // Тесты самого предзаказа включают его через vi.stubEnv и подменяют время.
      PREORDER: 'off',
    },
  },
})
