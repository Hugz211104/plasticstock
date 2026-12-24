import type { DemoProduct, DemoState, DemoTransaction, DemoMovement } from '@/features/demo/types';

export const DEMO_CATEGORIES = [
  'Hộp nhựa',
  'Ly nhựa',
  'Túi nilon',
  'Rổ nhựa',
  'Thau nhựa',
  'Chậu nhựa',
  'Hộp thực phẩm',
] as const;

interface RawProductSpec {
  sku: string;
  name: string;
  category: (typeof DEMO_CATEGORIES)[number];
  cartonFactor: number;
  packFactor: number;
  baseCost: number; // VND per base unit
  itemPrice: number; // Independent selling price for 1 item
  packPrice: number; // Independent selling price for 1 pack
  cartonPrice: number; // Independent selling price for 1 carton
  stockQty: number;
  minStock: number;
}

const RAW_SPECS: readonly RawProductSpec[] = [
  // Hộp nhựa (8)
  { sku: 'HN-001', name: 'Hộp nhựa chữ nhật 500ml nắp gài', category: 'Hộp nhựa', cartonFactor: 100, packFactor: 10, baseCost: 3800, itemPrice: 6000, packPrice: 55000, cartonPrice: 500000, stockQty: 240, minStock: 100 },
  { sku: 'HN-002', name: 'Hộp nhựa chữ nhật 750ml trong suốt', category: 'Hộp nhựa', cartonFactor: 100, packFactor: 10, baseCost: 4600, itemPrice: 7000, packPrice: 65000, cartonPrice: 610000, stockQty: 185, minStock: 100 },
  { sku: 'HN-003', name: 'Hộp nhựa chữ nhật 1000ml dày', category: 'Hộp nhựa', cartonFactor: 80, packFactor: 10, baseCost: 5900, itemPrice: 9000, packPrice: 82000, cartonPrice: 620000, stockQty: 60, minStock: 80 },
  { sku: 'HN-004', name: 'Hộp nhựa tròn 350ml nắp bật', category: 'Hộp nhựa', cartonFactor: 120, packFactor: 12, baseCost: 2700, itemPrice: 4500, packPrice: 48000, cartonPrice: 440000, stockQty: 310, minStock: 120 },
  { sku: 'HN-005', name: 'Hộp nhựa tròn 600ml chịu nhiệt', category: 'Hộp nhựa', cartonFactor: 100, packFactor: 10, baseCost: 4200, itemPrice: 6500, packPrice: 60000, cartonPrice: 560000, stockQty: 140, minStock: 80 },
  { sku: 'HN-006', name: 'Hộp nhựa vuông 1.5L có quai xách', category: 'Hộp nhựa', cartonFactor: 40, packFactor: 5, baseCost: 13500, itemPrice: 22000, packPrice: 102000, cartonPrice: 780000, stockQty: 48, minStock: 40 },
  { sku: 'HN-007', name: 'Hộp nhựa 2 ngăn mang đi 800ml', category: 'Hộp nhựa', cartonFactor: 100, packFactor: 20, baseCost: 4900, itemPrice: 7500, packPrice: 138000, cartonPrice: 640000, stockQty: 220, minStock: 100 },
  { sku: 'HN-008', name: 'Hộp nhựa đựng đồ đa năng 5L', category: 'Hộp nhựa', cartonFactor: 20, packFactor: 4, baseCost: 28000, itemPrice: 45000, packPrice: 168000, cartonPrice: 800000, stockQty: 14, minStock: 20 },

  // Ly nhựa (7)
  { sku: 'LN-001', name: 'Ly nhựa PP 360ml trà sữa', category: 'Ly nhựa', cartonFactor: 1000, packFactor: 50, baseCost: 520, itemPrice: 1000, packPrice: 38000, cartonPrice: 680000, stockQty: 1600, minStock: 500 },
  { sku: 'LN-002', name: 'Ly nhựa PP 500ml trơn', category: 'Ly nhựa', cartonFactor: 1000, packFactor: 50, baseCost: 650, itemPrice: 1200, packPrice: 46000, cartonPrice: 840000, stockQty: 1250, minStock: 500 },
  { sku: 'LN-003', name: 'Ly nhựa PP 700ml khổng lồ', category: 'Ly nhựa', cartonFactor: 500, packFactor: 50, baseCost: 980, itemPrice: 1800, packPrice: 70000, cartonPrice: 650000, stockQty: 300, minStock: 500 },
  { sku: 'LN-004', name: 'Ly nhựa PET 360ml nắp cầu', category: 'Ly nhựa', cartonFactor: 1000, packFactor: 50, baseCost: 780, itemPrice: 1500, packPrice: 55000, cartonPrice: 990000, stockQty: 1100, minStock: 400 },
  { sku: 'LN-005', name: 'Ly nhựa PET 500ml trong cao cấp', category: 'Ly nhựa', cartonFactor: 1000, packFactor: 50, baseCost: 920, itemPrice: 1800, packPrice: 66000, cartonPrice: 1180000, stockQty: 950, minStock: 400 },
  { sku: 'LN-006', name: 'Ly nhựa cứng uống nước 250ml', category: 'Ly nhựa', cartonFactor: 100, packFactor: 10, baseCost: 3400, itemPrice: 6000, packPrice: 54000, cartonPrice: 490000, stockQty: 160, minStock: 60 },
  { sku: 'LN-007', name: 'Ly nhựa sọc trắng 300ml', category: 'Ly nhựa', cartonFactor: 1000, packFactor: 50, baseCost: 420, itemPrice: 800, packPrice: 32000, cartonPrice: 560000, stockQty: 800, minStock: 500 },

  // Túi nilon (7)
  { sku: 'TN-001', name: 'Túi nilon xốp trắng 24x38cm (bịch)', category: 'Túi nilon', cartonFactor: 25, packFactor: 5, baseCost: 22000, itemPrice: 32000, packPrice: 150000, cartonPrice: 700000, stockQty: 62, minStock: 25 },
  { sku: 'TN-002', name: 'Túi nilon xốp trắng 30x50cm (bịch)', category: 'Túi nilon', cartonFactor: 25, packFactor: 5, baseCost: 23000, itemPrice: 34000, packPrice: 158000, cartonPrice: 740000, stockQty: 45, minStock: 25 },
  { sku: 'TN-003', name: 'Túi nilon bóng mỡ vàng 26cm (bịch)', category: 'Túi nilon', cartonFactor: 20, packFactor: 5, baseCost: 25000, itemPrice: 36000, packPrice: 170000, cartonPrice: 640000, stockQty: 16, minStock: 20 },
  { sku: 'TN-004', name: 'Túi nilon đen đựng rác 55x65cm (cuộn)', category: 'Túi nilon', cartonFactor: 50, packFactor: 10, baseCost: 11000, itemPrice: 18000, packPrice: 165000, cartonPrice: 760000, stockQty: 90, minStock: 40 },
  { sku: 'TN-005', name: 'Túi nilon đen đại 90x120cm (bịch)', category: 'Túi nilon', cartonFactor: 20, packFactor: 5, baseCost: 29000, itemPrice: 42000, packPrice: 198000, cartonPrice: 750000, stockQty: 32, minStock: 20 },
  { sku: 'TN-006', name: 'Túi zipper trong suốt 10x15cm (xấp 100)', category: 'Túi nilon', cartonFactor: 50, packFactor: 10, baseCost: 14000, itemPrice: 22000, packPrice: 205000, cartonPrice: 950000, stockQty: 75, minStock: 30 },
  { sku: 'TN-007', name: 'Túi chữ T đựng ly trà sữa (bịch)', category: 'Túi nilon', cartonFactor: 40, packFactor: 10, baseCost: 16500, itemPrice: 26000, packPrice: 245000, cartonPrice: 920000, stockQty: 58, minStock: 30 },

  // Rổ nhựa (7)
  { sku: 'RN-001', name: 'Rổ nhựa tròn 24cm màu xanh dương', category: 'Rổ nhựa', cartonFactor: 40, packFactor: 5, baseCost: 9500, itemPrice: 16000, packPrice: 75000, cartonPrice: 560000, stockQty: 70, minStock: 30 },
  { sku: 'RN-002', name: 'Rổ nhựa tròn 30cm màu đỏ', category: 'Rổ nhựa', cartonFactor: 30, packFactor: 5, baseCost: 14000, itemPrice: 23000, packPrice: 108000, cartonPrice: 600000, stockQty: 52, minStock: 25 },
  { sku: 'RN-003', name: 'Rổ nhựa tròn 36cm có tai cầm', category: 'Rổ nhựa', cartonFactor: 24, packFactor: 6, baseCost: 21000, itemPrice: 34000, packPrice: 192000, cartonPrice: 710000, stockQty: 18, minStock: 24 },
  { sku: 'RN-004', name: 'Rổ nhựa chữ nhật 35x25cm cao', category: 'Rổ nhựa', cartonFactor: 30, packFactor: 5, baseCost: 16000, itemPrice: 26000, packPrice: 122000, cartonPrice: 680000, stockQty: 44, minStock: 20 },
  { sku: 'RN-005', name: 'Rổ nhựa chữ nhật 45x32cm đựng rau', category: 'Rổ nhựa', cartonFactor: 20, packFactor: 5, baseCost: 24000, itemPrice: 39000, packPrice: 185000, cartonPrice: 700000, stockQty: 36, minStock: 20 },
  { sku: 'RN-006', name: 'Rổ nhựa úp chén có khay thoát nước', category: 'Rổ nhựa', cartonFactor: 12, packFactor: 3, baseCost: 42000, itemPrice: 68000, packPrice: 195000, cartonPrice: 740000, stockQty: 22, minStock: 12 },
  { sku: 'RN-007', name: 'Rổ nhựa mini để bàn 18x12cm', category: 'Rổ nhựa', cartonFactor: 60, packFactor: 10, baseCost: 5800, itemPrice: 10000, packPrice: 92000, cartonPrice: 510000, stockQty: 110, minStock: 40 },

  // Thau nhựa (7)
  { sku: 'TH-001', name: 'Thau nhựa tròn 32cm dày', category: 'Thau nhựa', cartonFactor: 30, packFactor: 5, baseCost: 16500, itemPrice: 27000, packPrice: 128000, cartonPrice: 720000, stockQty: 48, minStock: 20 },
  { sku: 'TH-002', name: 'Thau nhựa tròn 40cm màu xanh ngọc', category: 'Thau nhựa', cartonFactor: 24, packFactor: 4, baseCost: 23000, itemPrice: 37000, packPrice: 140000, cartonPrice: 790000, stockQty: 34, minStock: 20 },
  { sku: 'TH-003', name: 'Thau nhựa tròn 50cm giặt đồ', category: 'Thau nhựa', cartonFactor: 16, packFactor: 4, baseCost: 34000, itemPrice: 55000, packPrice: 210000, cartonPrice: 790000, stockQty: 12, minStock: 16 },
  { sku: 'TH-004', name: 'Thau nhựa tròn 60cm đại', category: 'Thau nhựa', cartonFactor: 12, packFactor: 3, baseCost: 48000, itemPrice: 76000, packPrice: 218000, cartonPrice: 830000, stockQty: 20, minStock: 12 },
  { sku: 'TH-005', name: 'Thau nhựa rửa mặt 28cm nhẹ', category: 'Thau nhựa', cartonFactor: 40, packFactor: 5, baseCost: 12000, itemPrice: 20000, packPrice: 94000, cartonPrice: 710000, stockQty: 66, minStock: 30 },
  { sku: 'TH-006', name: 'Thau nhựa hình chữ nhật 48x34cm', category: 'Thau nhựa', cartonFactor: 20, packFactor: 5, baseCost: 27500, itemPrice: 44000, packPrice: 208000, cartonPrice: 790000, stockQty: 28, minStock: 15 },
  { sku: 'TH-007', name: 'Thau nhựa có rổ lồng 30cm', category: 'Thau nhựa', cartonFactor: 20, packFactor: 5, baseCost: 26000, itemPrice: 42000, packPrice: 198000, cartonPrice: 750000, stockQty: 40, minStock: 20 },

  // Chậu nhựa (7)
  { sku: 'CN-001', name: 'Chậu nhựa trồng cây tròn 20cm nâu', category: 'Chậu nhựa', cartonFactor: 50, packFactor: 10, baseCost: 8000, itemPrice: 14000, packPrice: 130000, cartonPrice: 600000, stockQty: 92, minStock: 40 },
  { sku: 'CN-002', name: 'Chậu nhựa trồng cây tròn 28cm trắng', category: 'Chậu nhựa', cartonFactor: 30, packFactor: 5, baseCost: 15500, itemPrice: 26000, packPrice: 122000, cartonPrice: 690000, stockQty: 54, minStock: 25 },
  { sku: 'CN-003', name: 'Chậu nhựa dài ban công 65cm', category: 'Chậu nhựa', cartonFactor: 16, packFactor: 4, baseCost: 31000, itemPrice: 50000, packPrice: 190000, cartonPrice: 720000, stockQty: 10, minStock: 16 },
  { sku: 'CN-004', name: 'Chậu nhựa treo lan 18cm có móc', category: 'Chậu nhựa', cartonFactor: 60, packFactor: 10, baseCost: 6500, itemPrice: 12000, packPrice: 110000, cartonPrice: 610000, stockQty: 120, minStock: 50 },
  { sku: 'CN-005', name: 'Chậu nhựa lục giác 35cm giả gốm', category: 'Chậu nhựa', cartonFactor: 12, packFactor: 3, baseCost: 39000, itemPrice: 62000, packPrice: 178000, cartonPrice: 680000, stockQty: 18, minStock: 12 },
  { sku: 'CN-006', name: 'Chậu nhựa ươm cây đen mềm 15cm', category: 'Chậu nhựa', cartonFactor: 200, packFactor: 20, baseCost: 1100, itemPrice: 2000, packPrice: 36000, cartonPrice: 320000, stockQty: 380, minStock: 150 },
  { sku: 'CN-007', name: 'Đĩa lót chậu nhựa 24cm đồng bộ', category: 'Chậu nhựa', cartonFactor: 80, packFactor: 10, baseCost: 4200, itemPrice: 8000, packPrice: 72000, cartonPrice: 530000, stockQty: 130, minStock: 50 },

  // Hộp thực phẩm (7)
  { sku: 'TP-001', name: 'Hộp thực phẩm PP 450ml nắp kín gioăng', category: 'Hộp thực phẩm', cartonFactor: 60, packFactor: 6, baseCost: 11500, itemPrice: 19000, packPrice: 106000, cartonPrice: 980000, stockQty: 84, minStock: 40 },
  { sku: 'TP-002', name: 'Hộp thực phẩm PP 800ml dùng lò vi sóng', category: 'Hộp thực phẩm', cartonFactor: 48, packFactor: 6, baseCost: 16000, itemPrice: 26000, packPrice: 146000, cartonPrice: 1090000, stockQty: 72, minStock: 36 },
  { sku: 'TP-003', name: 'Hộp thực phẩm chữ nhật 1.2L 4 khóa', category: 'Hộp thực phẩm', cartonFactor: 36, packFactor: 6, baseCost: 22500, itemPrice: 36000, packPrice: 204000, cartonPrice: 1150000, stockQty: 42, minStock: 30 },
  { sku: 'TP-004', name: 'Hộp thực phẩm chữ nhật 2.2L trữ đông', category: 'Hộp thực phẩm', cartonFactor: 24, packFactor: 4, baseCost: 31000, itemPrice: 49000, packPrice: 186000, cartonPrice: 1050000, stockQty: 18, minStock: 24 },
  { sku: 'TP-005', name: 'Hộp thực phẩm tròn 1L nắp xoáy', category: 'Hộp thực phẩm', cartonFactor: 40, packFactor: 5, baseCost: 14500, itemPrice: 24000, packPrice: 112000, cartonPrice: 840000, stockQty: 60, minStock: 30 },
  { sku: 'TP-006', name: 'Hộp gia vị chia 4 ngăn trong suốt', category: 'Hộp thực phẩm', cartonFactor: 30, packFactor: 5, baseCost: 27000, itemPrice: 44000, packPrice: 208000, cartonPrice: 1180000, stockQty: 35, minStock: 20 },
  { sku: 'TP-007', name: 'Bộ 3 hộp thực phẩm lồng nhau 500-1000-1800ml', category: 'Hộp thực phẩm', cartonFactor: 20, packFactor: 5, baseCost: 48000, itemPrice: 78000, packPrice: 370000, cartonPrice: 1380000, stockQty: 26, minStock: 16 },
];

export function createInitialDemoState(): DemoState {
  const products: DemoProduct[] = RAW_SPECS.map((spec, idx) => ({
    id: `demo-p-${String(idx + 1).padStart(2, '0')}`,
    skuCode: spec.sku,
    name: spec.name,
    category: spec.category,
    baseUnitLabel: 'Cái',
    minStockLevel: spec.minStock,
    stockQty: spec.stockQty,
    averageUnitCost: spec.baseCost,
    inventoryValue: spec.stockQty * spec.baseCost,
    units: {
      thung: {
        code: 'thung',
        label: 'Thùng',
        factorToBase: spec.cartonFactor,
        sellingPrice: spec.cartonPrice,
        isPurchaseUnit: true,
        isSalesUnit: true,
      },
      goi: {
        code: 'goi',
        label: 'Gói',
        factorToBase: spec.packFactor,
        sellingPrice: spec.packPrice,
        isPurchaseUnit: false,
        isSalesUnit: true,
      },
      cai: {
        code: 'cai',
        label: 'Cái',
        factorToBase: 1,
        sellingPrice: spec.itemPrice,
        isPurchaseUnit: false,
        isSalesUnit: true,
      },
    },
  }));

  const now = Date.now();
  const daysAgo = (days: number, hourOffset = 0) =>
    new Date(now - days * 86_400_000 + hourOffset * 3_600_000).toISOString();

  const bySku = (sku: string) => {
    const found = products.find((p) => p.skuCode === sku);
    if (!found) throw new Error(`Missing demo SKU ${sku}`);
    return found;
  };

  const pHN1 = bySku('HN-001');
  const pLN2 = bySku('LN-002');
  const pTN1 = bySku('TN-001');
  const pTP2 = bySku('TP-002');
  const pRN1 = bySku('RN-001');

  const transactions: DemoTransaction[] = [
    {
      id: 'demo-tx-1',
      docNumber: 'DEMO-BH-0001',
      docType: 'sale',
      createdAt: daysAgo(4, 2),
      actorName: 'Tài khoản Demo 1',
      paymentMethod: 'cash',
      subtotalAmount: 555_000,
      discountTotal: 5_000,
      totalAmount: 550_000,
      cogsTotal: 418_000,
      items: [
        {
          productId: pHN1.id,
          productNameSnapshot: pHN1.name,
          skuCodeSnapshot: pHN1.skuCode,
          unitCode: 'thung',
          unitNameSnapshot: 'Thùng',
          conversionFactorSnapshot: 100,
          enteredQty: 1,
          baseQty: 100,
          unitPriceSnapshot: 500_000,
          discountType: 'fixed_vnd',
          discountValue: 5_000,
          discountAmount: 5_000,
          lineTotal: 495_000,
          unitCostSnapshot: 3_800,
          cogsTotalSnapshot: 380_000,
        },
        {
          productId: pHN1.id,
          productNameSnapshot: pHN1.name,
          skuCodeSnapshot: pHN1.skuCode,
          unitCode: 'goi',
          unitNameSnapshot: 'Gói',
          conversionFactorSnapshot: 10,
          enteredQty: 1,
          baseQty: 10,
          unitPriceSnapshot: 55_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 55_000,
          unitCostSnapshot: 3_800,
          cogsTotalSnapshot: 38_000,
        },
      ],
    },
    {
      id: 'demo-tx-2',
      docNumber: 'DEMO-BH-0002',
      docType: 'sale',
      createdAt: daysAgo(3, 1),
      actorName: 'Tài khoản Demo 2',
      paymentMethod: 'bank_transfer',
      subtotalAmount: 920_000,
      discountTotal: 0,
      totalAmount: 920_000,
      cogsTotal: 650_000,
      items: [
        {
          productId: pLN2.id,
          productNameSnapshot: pLN2.name,
          skuCodeSnapshot: pLN2.skuCode,
          unitCode: 'thung',
          unitNameSnapshot: 'Thùng',
          conversionFactorSnapshot: 1000,
          enteredQty: 1,
          baseQty: 1000,
          unitPriceSnapshot: 840_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 840_000,
          unitCostSnapshot: 650,
          cogsTotalSnapshot: 650_000,
        },
      ],
    },
    {
      id: 'demo-tx-3',
      docNumber: 'DEMO-PN-0003',
      docType: 'receive',
      createdAt: daysAgo(2, 0),
      actorName: 'Tài khoản Demo 1',
      note: 'Nhập hàng mẫu đầu kỳ (DEMO)',
      subtotalAmount: 1_100_000,
      discountTotal: 0,
      totalAmount: 1_100_000,
      cogsTotal: 0,
      items: [
        {
          productId: pTN1.id,
          productNameSnapshot: pTN1.name,
          skuCodeSnapshot: pTN1.skuCode,
          unitCode: 'thung',
          unitNameSnapshot: 'Thùng',
          conversionFactorSnapshot: 25,
          enteredQty: 2,
          baseQty: 50,
          unitPriceSnapshot: 550_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 1_100_000,
          unitCostSnapshot: 22_000,
          cogsTotalSnapshot: 0,
        },
      ],
    },
    {
      id: 'demo-tx-4',
      docNumber: 'DEMO-BH-0004',
      docType: 'sale',
      createdAt: daysAgo(1, 3),
      actorName: 'Tài khoản Demo 2',
      paymentMethod: 'cash',
      subtotalAmount: 368_000,
      discountTotal: 0,
      totalAmount: 368_000,
      cogsTotal: 255_000,
      items: [
        {
          productId: pTP2.id,
          productNameSnapshot: pTP2.name,
          skuCodeSnapshot: pTP2.skuCode,
          unitCode: 'goi',
          unitNameSnapshot: 'Gói',
          conversionFactorSnapshot: 6,
          enteredQty: 2,
          baseQty: 12,
          unitPriceSnapshot: 146_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 292_000,
          unitCostSnapshot: 16_000,
          cogsTotalSnapshot: 192_000,
        },
        {
          productId: pRN1.id,
          productNameSnapshot: pRN1.name,
          skuCodeSnapshot: pRN1.skuCode,
          unitCode: 'goi',
          unitNameSnapshot: 'Gói',
          conversionFactorSnapshot: 5,
          enteredQty: 1,
          baseQty: 5,
          unitPriceSnapshot: 75_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 75_000,
          unitCostSnapshot: 9_500,
          cogsTotalSnapshot: 47_500,
        },
      ],
    },
    {
      id: 'demo-tx-5',
      docNumber: 'DEMO-BH-0005',
      docType: 'sale',
      createdAt: daysAgo(0, -2),
      actorName: 'Tài khoản Demo 1',
      paymentMethod: 'bank_transfer',
      subtotalAmount: 700_000,
      discountTotal: 0,
      totalAmount: 700_000,
      cogsTotal: 550_000,
      items: [
        {
          productId: pTN1.id,
          productNameSnapshot: pTN1.name,
          skuCodeSnapshot: pTN1.skuCode,
          unitCode: 'thung',
          unitNameSnapshot: 'Thùng',
          conversionFactorSnapshot: 25,
          enteredQty: 1,
          baseQty: 25,
          unitPriceSnapshot: 700_000,
          discountType: 'none',
          discountValue: 0,
          discountAmount: 0,
          lineTotal: 700_000,
          unitCostSnapshot: 22_000,
          cogsTotalSnapshot: 550_000,
        },
      ],
    },
  ];

  const movements: DemoMovement[] = transactions.flatMap((tx) =>
    tx.items.map((item, idx) => ({
      id: `demo-mv-${tx.id}-${idx}`,
      docNumber: tx.docNumber,
      docType: tx.docType,
      productId: item.productId,
      skuCode: item.skuCodeSnapshot,
      productName: item.productNameSnapshot,
      unitLabel: item.unitNameSnapshot,
      enteredQty: item.enteredQty,
      conversionFactor: item.conversionFactorSnapshot,
      qtyDelta: tx.docType === 'receive' ? item.baseQty : -item.baseQty,
      valueDelta: tx.docType === 'receive' ? item.lineTotal : -item.cogsTotalSnapshot,
      balanceAfter: products.find((p) => p.id === item.productId)?.stockQty ?? 0,
      createdAt: tx.createdAt,
      note: tx.note,
    })),
  );

  return {
    version: 2,
    activeRole: 'ADMIN',
    products,
    transactions,
    movements,
    nextDocSeq: 6,
  };
}
