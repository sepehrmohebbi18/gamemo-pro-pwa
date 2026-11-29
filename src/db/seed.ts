import { db } from './schema';
import { formatShamsiDate } from '../utils/persian';
import type {
  AppSettings,
  AuditLog,
  BuffetCategory,
  BuffetProduct,
  ConsoleRental,
  ControllerAsset,
  Customer,
  Expense,
  GameSession,
  InventoryLog,
  Invoice,
  QrOrder,
  Reservation,
  Shift,
  StaffMember,
  Station,
  Tariff,
  Tournament,
  WalletLedgerEntry
} from '../types/domain';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function seedDatabaseIfEmpty(): Promise<void> {
  const stationCount = await db.stations.count();
  if (stationCount > 0) return;

  const now = Date.now();
  const todayShamsi = formatShamsiDate(now);
  const shiftId = 'shift_evening_01';
  const shiftStartMs = now - 5 * 3600 * 1000;

  // 1) تعرفه‌ها (Single Source of Truth)
  // نرخ دو دسته PS5 معادل ۱۲۰٬۰۰۰ تومان/ساعت تنظیم شده تا سشن مرجع ۲:۱۰:۰۵ دقیقاً ۲۶۰٬۰۰۰ تومان محاسبه شود.
  const tariffs: Tariff[] = [
    {
      id: 'tariff_ps5_std',
      title: 'تعرفه استاندارد پلی‌استیشن ۵',
      category: 'PS5',
      isVip: false,
      ratesPerHour: { 1: 120000, 2: 120000, 3: 160000, 4: 200000 },
      peakRatesPerHour: { 1: 120000, 2: 120000, 3: 180000, 4: 220000 },
      peakStartHour: 18,
      peakEndHour: 23,
      minChargeToman: 40000,
      roundingStep: 1000,
      roundingMode: 'nearest',
      specialServices: [
        { id: 'srv_extra_pad', name: 'دسته اضافه دوال‌سنس', pricingMode: 'HOURLY', unitPrice: 35000 },
        { id: 'srv_vr2', name: 'هدست واقعیت مجازی PSVR2', pricingMode: 'HOURLY', unitPrice: 90000 }
      ]
    },
    {
      id: 'tariff_pc_gaming',
      title: 'تعرفه سیستم گیمینگ',
      category: 'PC',
      isVip: false,
      ratesPerHour: { 1: 80000, 2: 80000, 3: 80000, 4: 80000 },
      peakRatesPerHour: { 1: 95000, 2: 95000, 3: 95000, 4: 95000 },
      peakStartHour: 18,
      peakEndHour: 23,
      minChargeToman: 30000,
      roundingStep: 1000,
      roundingMode: 'nearest',
      specialServices: [
        { id: 'srv_headset_pro', name: 'هدست حرفه‌ای بی‌سیم', pricingMode: 'FLAT', unitPrice: 25000 }
      ]
    },
    {
      id: 'tariff_vip_room',
      title: 'تعرفه اتاق وی‌آی‌پی اختصاصی',
      category: 'VIP',
      isVip: true,
      ratesPerHour: { 1: 220000, 2: 240000, 3: 280000, 4: 320000 },
      peakRatesPerHour: { 1: 250000, 2: 270000, 3: 310000, 4: 350000 },
      peakStartHour: 18,
      peakEndHour: 23,
      minChargeToman: 120000,
      roundingStep: 5000,
      roundingMode: 'nearest',
      specialServices: [
        { id: 'srv_vip_hookah', name: 'سرویس ویژه اتاق وی‌آی‌پی', pricingMode: 'FLAT', unitPrice: 120000 },
        { id: 'srv_vr_room', name: 'عینک واقعیت مجازی', pricingMode: 'HOURLY', unitPrice: 90000 }
      ]
    }
  ];

  // 2) ۱۲ ایستگاه کانونیکال: ۶× PS5، ۴× PC، ۲× اتاق VIP
  const stations: Station[] = [
    {
      id: 'st_ps5_1',
      name: 'پلی‌استیشن ۱',
      category: 'PS5',
      subtitle: 'PS5 — تک دسته',
      tariffId: 'tariff_ps5_std',
      status: 'FREE',
      activeSessionId: null,
      activeReservationId: null,
      relayConfig: { protocol: 'TASMOTA_HTTP', ipAddress: '192.168.1.101', port: 80, channel: 1, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: false, currentWatts: 2, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-1',
      sortOrder: 1,
      updatedAt: now
    },
    {
      id: 'st_ps5_2',
      name: 'پلی‌استیشن ۲',
      category: 'PS5',
      subtitle: 'PS5 — دو دسته',
      tariffId: 'tariff_ps5_std',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_ps5_2',
      activeReservationId: null,
      relayConfig: { protocol: 'TASMOTA_HTTP', ipAddress: '192.168.1.102', port: 80, channel: 1, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: true, currentWatts: 168, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-2',
      sortOrder: 2,
      updatedAt: now
    },
    {
      id: 'st_ps5_3',
      name: 'پلی‌استیشن ۳',
      category: 'PS5',
      subtitle: 'PS5 — دو دسته',
      tariffId: 'tariff_ps5_std',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_ps5_3_ref',
      activeReservationId: null,
      relayConfig: { protocol: 'TASMOTA_HTTP', ipAddress: '192.168.1.103', port: 80, channel: 1, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: true, currentWatts: 184, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-3',
      sortOrder: 3,
      updatedAt: now
    },
    {
      id: 'st_ps5_4',
      name: 'پلی‌استیشن ۴',
      category: 'PS5',
      subtitle: 'PS5 — دو دسته',
      tariffId: 'tariff_ps5_std',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_ps5_4',
      activeReservationId: null,
      relayConfig: { protocol: 'SHELLY_GEN1_HTTP', ipAddress: '192.168.1.104', port: 80, channel: 0, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: true, currentWatts: 155, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-4',
      sortOrder: 4,
      updatedAt: now
    },
    {
      id: 'st_ps5_5',
      name: 'پلی‌استیشن ۵',
      category: 'PS5',
      subtitle: 'PS5 — چهار دسته',
      tariffId: 'tariff_ps5_std',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_ps5_5',
      activeReservationId: null,
      relayConfig: { protocol: 'SHELLY_GEN2_RPC', ipAddress: '192.168.1.105', port: 80, channel: 0, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: true, currentWatts: 192, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-5',
      sortOrder: 5,
      updatedAt: now
    },
    {
      id: 'st_ps5_6',
      name: 'پلی‌استیشن ۶',
      category: 'PS5',
      subtitle: 'PS5 — دو دسته',
      tariffId: 'tariff_ps5_std',
      status: 'FREE',
      activeSessionId: null,
      activeReservationId: null,
      relayConfig: { protocol: 'TASMOTA_HTTP', ipAddress: '192.168.1.106', port: 80, channel: 1, gracePeriodSec: 60, powerThresholdWatts: 18 },
      hardwareState: { isRelayOn: false, currentWatts: 1, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-ps5-6',
      sortOrder: 6,
      updatedAt: now
    },
    {
      id: 'st_pc_1',
      name: 'کامپیوتر ۱',
      category: 'PC',
      subtitle: 'PC — گیمینگ RTX 4070',
      tariffId: 'tariff_pc_gaming',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_pc_1',
      activeReservationId: null,
      relayConfig: { protocol: 'MQTT_BRIDGE', ipAddress: '192.168.1.111', port: 1883, channel: 1, mqttTopic: 'gamemo/pc1', gracePeriodSec: 60, powerThresholdWatts: 35 },
      hardwareState: { isRelayOn: true, currentWatts: 310, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-pc-1',
      sortOrder: 7,
      updatedAt: now
    },
    {
      id: 'st_pc_2',
      name: 'کامپیوتر ۲',
      category: 'PC',
      subtitle: 'PC — گیمینگ',
      tariffId: 'tariff_pc_gaming',
      status: 'FREE',
      activeSessionId: null,
      activeReservationId: null,
      relayConfig: { protocol: 'MQTT_BRIDGE', ipAddress: '192.168.1.112', port: 1883, channel: 1, mqttTopic: 'gamemo/pc2', gracePeriodSec: 60, powerThresholdWatts: 35 },
      hardwareState: { isRelayOn: false, currentWatts: 0, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-pc-2',
      sortOrder: 8,
      updatedAt: now
    },
    {
      id: 'st_pc_3',
      name: 'کامپیوتر ۳',
      category: 'PC',
      subtitle: 'PC — گیمینگ',
      tariffId: 'tariff_pc_gaming',
      status: 'PREPAID_LIMITED',
      activeSessionId: 'sess_pc_3',
      activeReservationId: null,
      relayConfig: { protocol: 'MQTT_BRIDGE', ipAddress: '192.168.1.113', port: 1883, channel: 1, mqttTopic: 'gamemo/pc3', gracePeriodSec: 60, powerThresholdWatts: 35 },
      hardwareState: { isRelayOn: true, currentWatts: 285, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-pc-3',
      sortOrder: 9,
      updatedAt: now
    },
    {
      id: 'st_pc_4',
      name: 'کامپیوتر ۴',
      category: 'PC',
      subtitle: 'PC — گیمینگ',
      tariffId: 'tariff_pc_gaming',
      status: 'CLOSED',
      activeSessionId: null,
      activeReservationId: null,
      closedReason: 'خارج از سرویس — تعمیر دسته و کیبورد',
      relayConfig: { protocol: 'NONE', ipAddress: '', port: 80, channel: 1, gracePeriodSec: 60, powerThresholdWatts: 35 },
      hardwareState: { isRelayOn: false, currentWatts: 0, lastPingMs: now, unregisteredOnSinceMs: null, online: false },
      qrToken: 'qr-pc-4',
      sortOrder: 10,
      updatedAt: now
    },
    {
      id: 'st_vip_1',
      name: 'اتاق وی‌آی‌پی ۱',
      category: 'VIP',
      subtitle: 'VIP — نمایشگر ۶۵ اینچ',
      tariffId: 'tariff_vip_room',
      status: 'RESERVED',
      activeSessionId: null,
      activeReservationId: 'res_vip1_shayan',
      relayConfig: { protocol: 'SHELLY_GEN2_RPC', ipAddress: '192.168.1.121', port: 80, channel: 0, gracePeriodSec: 90, powerThresholdWatts: 25 },
      hardwareState: { isRelayOn: false, currentWatts: 3, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-vip-1',
      sortOrder: 11,
      updatedAt: now
    },
    {
      id: 'st_vip_2',
      name: 'اتاق وی‌آی‌پی ۲',
      category: 'VIP',
      subtitle: 'VIP — نمایشگر ۷۵ اینچ',
      tariffId: 'tariff_vip_room',
      status: 'OPEN_TIME',
      activeSessionId: 'sess_vip_2',
      activeReservationId: null,
      relayConfig: { protocol: 'SHELLY_GEN2_RPC', ipAddress: '192.168.1.122', port: 80, channel: 0, gracePeriodSec: 90, powerThresholdWatts: 25 },
      hardwareState: { isRelayOn: true, currentWatts: 245, lastPingMs: now, unregisteredOnSinceMs: null, online: true },
      qrToken: 'qr-vip-2',
      sortOrder: 12,
      updatedAt: now
    }
  ];

  // 3) مشتریان
  const customers: Customer[] = [
    {
      id: 'cust_armin',
      subscriptionCode: 'GM-1003',
      fullName: 'آرمین صبوری',
      mobile: '09123456789',
      birthDateShamsi: '۱۳۸۰/۰۷/۱۴',
      walletBalanceToman: 350000,
      creditDebtLimitToman: 500000,
      cashbackPercent: 5,
      loyaltyTier: 'GOLD',
      totalPlayMinutes: 1840,
      totalSpentToman: 4650000,
      createdAtMs: now - 40 * 86400 * 1000
    },
    {
      id: 'cust_shayan',
      subscriptionCode: 'GM-1004',
      fullName: 'گروه شایان',
      mobile: '09128889900',
      birthDateShamsi: '۱۳۷۸/۰۲/۲۰',
      walletBalanceToman: 920000,
      creditDebtLimitToman: 1000000,
      cashbackPercent: 7,
      loyaltyTier: 'VIP',
      totalPlayMinutes: 3920,
      totalSpentToman: 12800000,
      createdAtMs: now - 85 * 86400 * 1000
    },
    {
      id: 'cust_amir',
      subscriptionCode: 'GM-1001',
      fullName: 'امیرحسین رضایی',
      mobile: '09121112233',
      birthDateShamsi: '۱۳۸۱/۱۱/۰۳',
      walletBalanceToman: 185000,
      creditDebtLimitToman: 500000,
      cashbackPercent: 5,
      loyaltyTier: 'SILVER',
      totalPlayMinutes: 980,
      totalSpentToman: 2450000,
      createdAtMs: now - 30 * 86400 * 1000
    },
    {
      id: 'cust_mehdi',
      subscriptionCode: 'GM-1002',
      fullName: 'مهدی کریمی',
      mobile: '09354445566',
      birthDateShamsi: '۱۳۷۹/۰۵/۱۲',
      walletBalanceToman: -240000,
      creditDebtLimitToman: 500000,
      cashbackPercent: 3,
      loyaltyTier: 'BRONZE',
      totalPlayMinutes: 740,
      totalSpentToman: 1890000,
      createdAtMs: now - 25 * 86400 * 1000
    },
    {
      id: 'cust_soroush',
      subscriptionCode: 'GM-1005',
      fullName: 'سروش محمدی',
      mobile: '09197778811',
      birthDateShamsi: '۱۳۸۲/۰۹/۲۸',
      walletBalanceToman: 120000,
      creditDebtLimitToman: 300000,
      cashbackPercent: 5,
      loyaltyTier: 'SILVER',
      totalPlayMinutes: 640,
      totalSpentToman: 1560000,
      createdAtMs: now - 18 * 86400 * 1000
    }
  ];

  // 4) دسته‌بندی و کالاهای بوفه
  const buffetCategories: BuffetCategory[] = [
    { id: 'cat_drink', name: 'نوشیدنی سرد', sortOrder: 1 },
    { id: 'cat_hot', name: 'نوشیدنی گرم', sortOrder: 2 },
    { id: 'cat_snack', name: 'اسنک و ساندویچ', sortOrder: 3 },
    { id: 'cat_chips', name: 'تنقلات و چیپس', sortOrder: 4 }
  ];

  const buffetProducts: BuffetProduct[] = [
    {
      id: 'prod_redbull',
      categoryId: 'cat_drink',
      name: 'نوشابه انرژی‌زا ردبول ۲۵۰ میلی‌لیتر',
      sku: 'DRK-001',
      purchasePriceLast: 54000,
      weightedAverageCost: 54000,
      salePrice: 75000,
      stockQty: 38,
      minStockAlert: 10,
      updatedAt: now
    },
    {
      id: 'prod_jambon_snack',
      categoryId: 'cat_snack',
      name: 'اسنک ژامبون تنوری ویژه',
      sku: 'SNK-001',
      purchasePriceLast: 38000,
      weightedAverageCost: 38000,
      salePrice: 65000,
      stockQty: 22,
      minStockAlert: 8,
      updatedAt: now
    },
    {
      id: 'prod_kettle_chips',
      categoryId: 'cat_chips',
      name: 'چیپس کتل نمکی بزرگ',
      sku: 'CHP-001',
      purchasePriceLast: 26000,
      weightedAverageCost: 26000,
      salePrice: 45000,
      stockQty: 44,
      minStockAlert: 12,
      updatedAt: now
    },
    {
      id: 'prod_espresso',
      categoryId: 'cat_hot',
      name: 'دبل اسپرسو عربیکا',
      sku: 'HOT-001',
      purchasePriceLast: 18000,
      weightedAverageCost: 18000,
      salePrice: 55000,
      stockQty: 60,
      minStockAlert: 15,
      updatedAt: now
    },
    {
      id: 'prod_ice_tea',
      categoryId: 'cat_drink',
      name: 'آیس‌تی هلو ۳۳۰ میلی‌لیتر',
      sku: 'DRK-002',
      purchasePriceLast: 22000,
      weightedAverageCost: 22000,
      salePrice: 38000,
      stockQty: 7,
      minStockAlert: 10,
      updatedAt: now
    },
    {
      id: 'prod_water',
      categoryId: 'cat_drink',
      name: 'آب معدنی ۵۰۰ میلی‌لیتر',
      sku: 'DRK-003',
      purchasePriceLast: 6000,
      weightedAverageCost: 6000,
      salePrice: 12000,
      stockQty: 72,
      minStockAlert: 20,
      updatedAt: now
    }
  ];

  // 5) سشن‌های فعال (۷ ایستگاه اشغال: ۵× PS5، ۲× PC؟ -> ۶ فعال + ۱ رزرو؛ یا ۵ فعال + ۲ فعال = ۷ از ۱۲)
  // بیایید دقیقاً ۷ سشن فعال بسازیم؟ نه، ۱ ایستگاه رزرو شده و ۱ بسته داریم، ۴ آزاد پس حداکثر ۶ سشن فعال از ۱۲!
  // اجازه بده ایستگاه ۶ یا ۲ را چک کنیم: بالا st_ps5_1(FREE), st_ps5_2(BUSY), st_ps5_3(BUSY), st_ps5_4(BUSY), st_ps5_5(BUSY), st_ps5_6(FREE), st_pc_1(BUSY), st_pc_2(FREE), st_pc_3(BUSY), st_pc_4(CLOSED), st_vip_1(RESERVED), st_vip_2(BUSY)
  // جمع فعال: ۷ ایستگاه (PS5 2,3,4,5 + PC 1,3 + VIP 2 = ۷ ایستگاه فعال از ۱۲)!
  const refDurationMs = (2 * 3600 + 10 * 60 + 5) * 1000; // ۰۲:۱۰:۰۵ دقیق
  const refStartMs = now - refDurationMs;

  const sessions: GameSession[] = [
    {
      id: 'sess_ps5_3_ref',
      stationId: 'st_ps5_3',
      stationName: 'پلی‌استیشن ۳',
      customerId: 'cust_armin',
      customerName: 'آرمین صبوری',
      mode: 'OPEN_TIME',
      startMs: refStartMs,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 2,
      segments: [
        {
          id: 'seg_ref_1',
          startMs: refStartMs,
          endMs: null,
          controllers: 2,
          pausedMs: 0
        }
      ],
      specialServices: [],
      buffetItems: [
        { productId: 'prod_redbull', name: 'نوشابه انرژی‌زا ردبول ۲۵۰ میلی‌لیتر', qty: 2, unitPrice: 75000, unitCostWac: 54000 },
        { productId: 'prod_jambon_snack', name: 'اسنک ژامبون تنوری ویژه', qty: 1, unitPrice: 65000, unitCostWac: 38000 },
        { productId: 'prod_kettle_chips', name: 'چیپس کتل نمکی بزرگ', qty: 1, unitPrice: 45000, unitCostWac: 26000 }
      ],
      transferHistory: [],
      defaultDiscountToman: 26000,
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_ps5_5',
      stationId: 'st_ps5_5',
      stationName: 'پلی‌استیشن ۵',
      customerId: 'cust_soroush',
      customerName: 'سروش محمدی',
      mode: 'OPEN_TIME',
      startMs: now - (47 * 60 + 19) * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 4,
      segments: [
        {
          id: 'seg_ps5_5_1',
          startMs: now - (47 * 60 + 19) * 1000,
          endMs: null,
          controllers: 4,
          pausedMs: 0
        }
      ],
      specialServices: [],
      buffetItems: [
        { productId: 'prod_kettle_chips', name: 'چیپس کتل نمکی بزرگ', qty: 1, unitPrice: 45000, unitCostWac: 26000 }
      ],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_ps5_2',
      stationId: 'st_ps5_2',
      stationName: 'پلی‌استیشن ۲',
      customerId: 'cust_amir',
      customerName: 'امیرحسین رضایی',
      mode: 'OPEN_TIME',
      startMs: now - 72 * 60 * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 2,
      segments: [{ id: 'seg_ps5_2_1', startMs: now - 72 * 60 * 1000, endMs: null, controllers: 2, pausedMs: 0 }],
      specialServices: [],
      buffetItems: [{ productId: 'prod_espresso', name: 'دبل اسپرسو عربیکا', qty: 1, unitPrice: 55000, unitCostWac: 18000 }],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_ps5_4',
      stationId: 'st_ps5_4',
      stationName: 'پلی‌استیشن ۴',
      customerId: null,
      customerName: 'مشتری عبوری',
      mode: 'OPEN_TIME',
      startMs: now - 35 * 60 * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 2,
      segments: [{ id: 'seg_ps5_4_1', startMs: now - 35 * 60 * 1000, endMs: null, controllers: 2, pausedMs: 0 }],
      specialServices: [],
      buffetItems: [],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_pc_1',
      stationId: 'st_pc_1',
      stationName: 'کامپیوتر ۱',
      customerId: 'cust_mehdi',
      customerName: 'مهدی کریمی',
      mode: 'OPEN_TIME',
      startMs: now - 95 * 60 * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 1,
      segments: [{ id: 'seg_pc_1_1', startMs: now - 95 * 60 * 1000, endMs: null, controllers: 1, pausedMs: 0 }],
      specialServices: [],
      buffetItems: [{ productId: 'prod_ice_tea', name: 'آیس‌تی هلو ۳۳۰ میلی‌لیتر', qty: 1, unitPrice: 38000, unitCostWac: 22000 }],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_pc_3',
      stationId: 'st_pc_3',
      stationName: 'کامپیوتر ۳',
      customerId: null,
      customerName: 'پویا شریفی',
      mode: 'PREPAID_TIME',
      prepaidLimitMinutes: 120,
      startMs: now - 54 * 60 * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 1,
      segments: [{ id: 'seg_pc_3_1', startMs: now - 54 * 60 * 1000, endMs: null, controllers: 1, pausedMs: 0 }],
      specialServices: [],
      buffetItems: [],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    },
    {
      id: 'sess_vip_2',
      stationId: 'st_vip_2',
      stationName: 'اتاق وی‌آی‌پی ۲',
      customerId: null,
      customerName: 'تیم رادین',
      mode: 'OPEN_TIME',
      startMs: now - 88 * 60 * 1000,
      endMs: null,
      pausedAtMs: null,
      currentControllers: 4,
      segments: [{ id: 'seg_vip_2_1', startMs: now - 88 * 60 * 1000, endMs: null, controllers: 4, pausedMs: 0 }],
      specialServices: [],
      buffetItems: [
        { productId: 'prod_redbull', name: 'نوشابه انرژی‌زا ردبول ۲۵۰ میلی‌لیتر', qty: 2, unitPrice: 75000, unitCostWac: 54000 }
      ],
      transferHistory: [],
      status: 'ACTIVE',
      operatorId: 'staff_1',
      updatedAt: now
    }
  ];

  // 6) فاکتورهای تکمیل‌شده شیفت فعلی — منبع واقعی جمع‌های مالی و فروش شیفت
  const invoices: Invoice[] = [
    {
      id: 'inv_101',
      invoiceNumber: 'INV-1405-101',
      sessionId: 'sess_hist_1',
      stationName: 'اتاق وی‌آی‌پی ۱',
      customerId: 'cust_shayan',
      customerName: 'گروه شایان',
      gameRawToman: 960000,
      gameRoundedToman: 960000,
      specialServicesToman: 120000,
      buffetTotalToman: 340000,
      buffetCogsToman: 196000,
      discountToman: 0,
      totalPayableToman: 1420000,
      payments: { cashToman: 420000, posToman: 1000000, cardToCardToman: 0, walletDeductToman: 0, creditDebtToman: 0 },
      dong: { people: 4, perPersonExactToman: 355000, amountsToman: [355000, 355000, 355000, 355000], perPersonRoundedUpToman: 355000, roundingExtraToman: 0 },
      cashbackAwardedToman: 99400,
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 3.5 * 3600 * 1000
    },
    {
      id: 'inv_102',
      invoiceNumber: 'INV-1405-102',
      sessionId: 'sess_hist_2',
      stationName: 'پلی‌استیشن ۴',
      customerId: 'cust_amir',
      customerName: 'امیرحسین رضایی',
      gameRawToman: 320000,
      gameRoundedToman: 320000,
      specialServicesToman: 0,
      buffetTotalToman: 185000,
      buffetCogsToman: 102000,
      discountToman: 0,
      totalPayableToman: 505000,
      payments: { cashToman: 0, posToman: 320000, cardToCardToman: 0, walletDeductToman: 185000, creditDebtToman: 0 },
      cashbackAwardedToman: 25250,
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 2.4 * 3600 * 1000
    },
    {
      id: 'inv_103',
      invoiceNumber: 'INV-1405-103',
      sessionId: null,
      stationName: 'فروش عبوری بوفه',
      customerId: null,
      customerName: 'مشتری عبوری',
      gameRawToman: 0,
      gameRoundedToman: 0,
      specialServicesToman: 0,
      buffetTotalToman: 245000,
      buffetCogsToman: 148000,
      discountToman: 0,
      totalPayableToman: 245000,
      payments: { cashToman: 120000, posToman: 125000, cardToCardToman: 0, walletDeductToman: 0, creditDebtToman: 0 },
      cashbackAwardedToman: 0,
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 1.8 * 3600 * 1000
    },
    {
      id: 'inv_104',
      invoiceNumber: 'INV-1405-104',
      sessionId: 'sess_hist_4',
      stationName: 'پلی‌استیشن ۶',
      customerId: 'cust_mehdi',
      customerName: 'مهدی کریمی',
      gameRawToman: 480000,
      gameRoundedToman: 480000,
      specialServicesToman: 0,
      buffetTotalToman: 145000,
      buffetCogsToman: 84000,
      discountToman: 25000,
      totalPayableToman: 600000,
      payments: { cashToman: 200000, posToman: 160000, cardToCardToman: 0, walletDeductToman: 0, creditDebtToman: 240000 },
      cashbackAwardedToman: 0,
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 1.1 * 3600 * 1000
    }
  ];

  // 7) رزروها (اتاق وی‌آی‌پی ۱ = گروه شایان)
  const reservations: Reservation[] = [
    {
      id: 'res_vip1_shayan',
      stationId: 'st_vip_1',
      stationName: 'اتاق وی‌آی‌پی ۱',
      customerId: 'cust_shayan',
      customerName: 'گروه شایان',
      customerMobile: '09128889900',
      dateShamsi: todayShamsi,
      startHour: 18,
      startMinute: 30,
      durationMinutes: 180,
      controllers: 4,
      depositToman: 200000,
      notes: 'تورنمنت دوستانه فیفا با سرویس ویژه',
      status: 'CONFIRMED',
      createdAtMs: now - 4 * 3600 * 1000
    },
    {
      id: 'res_ps5_1_evening',
      stationId: 'st_ps5_1',
      stationName: 'پلی‌استیشن ۱',
      customerId: 'cust_amir',
      customerName: 'امیرحسین رضایی',
      customerMobile: '09121112233',
      dateShamsi: todayShamsi,
      startHour: 20,
      startMinute: 0,
      durationMinutes: 120,
      controllers: 2,
      depositToman: 100000,
      notes: 'رزرو آنلاین تلفنی',
      status: 'CONFIRMED',
      createdAtMs: now - 2 * 3600 * 1000
    }
  ];

  // 8) سفارش QR در انتظار تأیید صندوقدار
  const qrOrders: QrOrder[] = [
    {
      id: 'qr_ord_1',
      stationId: 'st_ps5_5',
      stationName: 'پلی‌استیشن ۵',
      items: [
        { productId: 'prod_redbull', name: 'نوشابه انرژی‌زا ردبول ۲۵۰ میلی‌لیتر', qty: 2, unitPrice: 75000 },
        { productId: 'prod_water', name: 'آب معدنی ۵۰۰ میلی‌لیتر', qty: 1, unitPrice: 12000 }
      ],
      status: 'PENDING',
      createdAtMs: now - 4 * 60 * 1000
    }
  ];

  // 9) تورنمنت فعال
  const tournaments: Tournament[] = [
    {
      id: 'tour_fc26_cup',
      title: 'جام زمستانی FC 26 — گیم‌نت پرو',
      gameTitle: 'FC26/FIFA',
      format: 'KNOCKOUT',
      entryFeeToman: 250000,
      prizePoolToman: 1500000,
      participants: [
        { id: 'p_1', name: 'آرمین صبوری', mobile: '09123456789', paid: true, seed: 1 },
        { id: 'p_2', name: 'سروش محمدی', mobile: '09197778811', paid: true, seed: 2 },
        { id: 'p_3', name: 'امیرحسین رضایی', mobile: '09121112233', paid: true, seed: 3 },
        { id: 'p_4', name: 'شایان مرادی', mobile: '09128889900', paid: true, seed: 4 }
      ],
      matches: [
        {
          matchId: 'm_sf_1',
          round: 1,
          matchOrder: 1,
          player1Id: 'p_1',
          player2Id: 'p_4',
          score1: 3,
          score2: 1,
          winnerId: 'p_1',
          stationName: 'پلی‌استیشن ۱'
        },
        {
          matchId: 'm_sf_2',
          round: 1,
          matchOrder: 2,
          player1Id: 'p_2',
          player2Id: 'p_3',
          score1: 0,
          score2: 0,
          winnerId: null,
          stationName: 'پلی‌استیشن ۶'
        },
        {
          matchId: 'm_fin',
          round: 2,
          matchOrder: 1,
          player1Id: 'p_1',
          player2Id: null,
          score1: 0,
          score2: 0,
          winnerId: null,
          stationName: 'اتاق وی‌آی‌پی ۱'
        }
      ],
      status: 'LIVE',
      createdAtMs: now - 86400 * 1000
    }
  ];

  // 10) شیفت و هزینه‌ها
  const shifts: Shift[] = [
    {
      id: shiftId,
      title: 'شیفت عصر',
      operatorId: 'staff_1',
      operatorName: 'حسین رضازاده',
      startedAtMs: shiftStartMs,
      closedAtMs: null,
      openingCashToman: 1500000,
      expectedCashToman: 1500000 + 740000 - 180000,
      actualCountedCashToman: null,
      posTotalToman: 1605000,
      cardToCardTotalToman: 0,
      walletUsedTotalToman: 185000,
      newCreditDebtToman: 240000,
      expensesCashToman: 180000,
      discrepancyToman: 0,
      notes: 'شیفت فعال در حال اجرا'
    }
  ];

  const expenses: Expense[] = [
    {
      id: 'exp_1',
      title: 'خرید یخ و ملزومات بوفه',
      category: 'BUFFET_RESTOCK',
      amountToman: 180000,
      paidFrom: 'CASH_DRAWER',
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 3 * 3600 * 1000
    },
    {
      id: 'exp_2',
      title: 'سرویس و تعویض آنالوگ دسته ۳',
      category: 'EQUIPMENT_REPAIR',
      amountToman: 420000,
      paidFrom: 'BANK_CARD',
      shiftId,
      operatorId: 'staff_1',
      createdAtMs: now - 2 * 3600 * 1000
    }
  ];

  // 11) کارکنان، لجر کیف پول، کاردکس انبار، دسته‌ها و اجاره
  const staff: StaffMember[] = [
    { id: 'staff_1', fullName: 'حسین رضازاده', mobile: '09120001122', role: 'CASHIER', active: true, shiftLabel: 'شیفت عصر', pinCode: '1234' },
    { id: 'staff_admin', fullName: 'امیرحسین قدیمی', mobile: '09120000001', role: 'MANAGER', active: true, shiftLabel: 'مدیریت مجموعه', pinCode: '9999' }
  ];

  const walletLedger: WalletLedgerEntry[] = [
    {
      id: 'wl_1',
      customerId: 'cust_armin',
      customerName: 'آرمین صبوری',
      type: 'DEPOSIT',
      amountToman: 350000,
      resultingBalanceToman: 350000,
      paymentMethod: 'POS',
      note: 'شارژ اولیه کیف پول باشگاه',
      operatorId: 'staff_1',
      operatorName: 'حسین رضازاده',
      createdAtMs: now - 5 * 86400 * 1000
    },
    {
      id: 'wl_2',
      customerId: 'cust_mehdi',
      customerName: 'مهدی کریمی',
      type: 'CREDIT_DEBT',
      amountToman: -240000,
      resultingBalanceToman: -240000,
      paymentMethod: 'SYSTEM',
      referenceId: 'inv_104',
      note: 'ثبت مانده نسیه فاکتور INV-1405-104',
      operatorId: 'staff_1',
      operatorName: 'حسین رضازاده',
      createdAtMs: now - 1.1 * 3600 * 1000
    }
  ];

  const inventoryLogs: InventoryLog[] = [
    {
      id: 'ilog_1',
      productId: 'prod_redbull',
      productName: 'نوشابه انرژی‌زا ردبول ۲۵۰ میلی‌لیتر',
      type: 'PURCHASE_IN',
      qtyDelta: 48,
      unitCost: 54000,
      resultingStock: 48,
      resultingWac: 54000,
      referenceId: 'PO-1405-01',
      note: 'ورود بار ابتدای هفته',
      timestampMs: now - 2 * 86400 * 1000,
      operatorId: 'staff_admin'
    }
  ];

  const controllers: ControllerAsset[] = [
    { id: 'ctrl_1', serialNumber: 'DS5-8821-W', consoleType: 'PS5_DUALSENSE', colorLabel: 'سفید دوال‌سنس', assignedStationId: 'st_ps5_3', healthStatus: 'HEALTHY', repairHistory: [] },
    { id: 'ctrl_2', serialNumber: 'DS5-8822-B', consoleType: 'PS5_DUALSENSE', colorLabel: 'مشکی مات', assignedStationId: 'st_ps5_3', healthStatus: 'HEALTHY', repairHistory: [] },
    {
      id: 'ctrl_3',
      serialNumber: 'DS5-8829-R',
      consoleType: 'PS5_DUALSENSE',
      colorLabel: 'قرمز کیهانی',
      assignedStationId: 'st_pc_4',
      healthStatus: 'DRIFT_ISSUE',
      repairHistory: [{ dateMs: now - 7 * 86400 * 1000, issueType: 'دریفت آنالوگ چپ', costToman: 420000, technicianNote: 'در انتظار تعویض پتانسیومتر' }]
    }
  ];

  const rentals: ConsoleRental[] = [
    {
      id: 'rent_1',
      customerId: 'cust_amir',
      customerName: 'امیرحسین رضایی',
      customerMobile: '09121112233',
      nationalIdNumber: '۰۰۲۳۴۵۶۷۸۹',
      collateralType: 'ID_CARD',
      collateralSerialAndNote: 'کارت ملی هوشمند نزد صندوق',
      itemsRented: [{ assetType: 'CONSOLE', serialOrTitle: 'PS5 Slim + ۲ دسته', dailyRateToman: 450000 }],
      rentedOutAtMs: now - 16 * 3600 * 1000,
      dueReturnAtMs: now + 8 * 3600 * 1000,
      returnedAtMs: null,
      lateFeePerHourToman: 60000,
      totalCollectedToman: 450000,
      status: 'ACTIVE_OUT'
    }
  ];

  const settings: AppSettings = {
    id: 'default',
    venueName: 'گیم‌نت پرو',
    branchName: 'شعبه مرکزی',
    theme: 'night',
    voiceAlertEnabled: true,
    antiFraudEnabled: true,
    antiFraudSeconds: 180,
    googleDriveBackupEnabled: false,
    smsGatewayEnabled: false,
    smsProvider: 'KAVENEGAR',
    activeOperatorId: 'staff_1',
    activeOperatorName: 'حسین رضازاده',
    lastBackupAtMs: null
  };

  // لاگ حسابرسی زنجیره‌هش اولیه
  const genesisHash = '0000000000000000000000000000000000000000000000000000000000000000';
  const ts1 = now - 5 * 3600 * 1000;
  const meta1 = JSON.stringify({ shiftId, openingCashToman: 1500000 });
  const hash1 = await sha256Hex(`${genesisHash}|1|${ts1}|staff_1|SESSION_STARTED|${meta1}`);

  const auditLogs: AuditLog[] = [
    {
      id: 'audit_1',
      sequenceNumber: 1,
      timestampMs: ts1,
      operatorId: 'staff_1',
      operatorName: 'حسین رضازاده',
      actionType: 'SESSION_STARTED',
      severity: 'INFO',
      description: 'شروع شیفت عصر و ثبت تنخواه افتتاحیه ۱٬۵۰۰٬۰۰۰ تومان',
      metadataJson: meta1,
      previousHash: genesisHash,
      currentHash: hash1
    }
  ];

  await db.transaction(
    'rw',
    [
      db.tariffs,
      db.stations,
      db.customers,
      db.buffetCategories,
      db.buffetProducts,
      db.sessions,
      db.invoices,
      db.reservations,
      db.qrOrders,
      db.tournaments,
      db.shifts,
      db.expenses,
      db.staff,
      db.walletLedger,
      db.inventoryLogs,
      db.controllers,
      db.rentals,
      db.appSettings,
      db.auditLogs
    ],
    async () => {
      await db.tariffs.bulkPut(tariffs);
      await db.stations.bulkPut(stations);
      await db.customers.bulkPut(customers);
      await db.buffetCategories.bulkPut(buffetCategories);
      await db.buffetProducts.bulkPut(buffetProducts);
      await db.sessions.bulkPut(sessions);
      await db.invoices.bulkPut(invoices);
      await db.reservations.bulkPut(reservations);
      await db.qrOrders.bulkPut(qrOrders);
      await db.tournaments.bulkPut(tournaments);
      await db.shifts.bulkPut(shifts);
      await db.expenses.bulkPut(expenses);
      await db.staff.bulkPut(staff);
      await db.walletLedger.bulkPut(walletLedger);
      await db.inventoryLogs.bulkPut(inventoryLogs);
      await db.controllers.bulkPut(controllers);
      await db.rentals.bulkPut(rentals);
      await db.appSettings.put(settings);
      await db.auditLogs.bulkPut(auditLogs);
    }
  );
}
