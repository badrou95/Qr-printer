export type Role = 'client' | 'merchant' | 'employee' | 'super_admin';

export type Language = 'fr' | 'ar' | 'en';

export type ThemeMode = 'light' | 'dark';

export type ServiceType = 'print' | 'photocopy' | 'scan';

export type PaperFormat = 'A4' | 'A3' | 'A5';

export type ColorMode = 'bw' | 'color';

export type SidesMode = 'simplex' | 'duplex';

export type OrientationMode = 'portrait' | 'landscape' | 'auto';

export type FitMode = 'fit' | 'actual';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'on_hold'
  | 'queued_bridge'
  | 'printing'
  | 'ready'
  | 'completed'
  | 'refused'
  | 'error';

export type ProcurementStatus =
  | 'draft'
  | 'pending'
  | 'verifying'
  | 'approved'
  | 'rejected';

export type EmployeePermission =
  | 'orders.read'
  | 'orders.manage'
  | 'print.dispatch'
  | 'hardware.read'
  | 'hardware.manage'
  | 'pricing.manage'
  | 'credits.sell'
  | 'credits.procure'
  | 'settings.manage'
  | 'stats.read';

export const ALL_EMPLOYEE_PERMISSIONS: EmployeePermission[] = [
  'orders.read',
  'orders.manage',
  'print.dispatch',
  'hardware.read',
  'hardware.manage',
  'pricing.manage',
  'credits.sell',
  'credits.procure',
  'settings.manage',
  'stats.read',
];

export interface User {
  id: string;
  email: string;
  name: string;
  phone: string;
  role: Role;
  merchantId: string | null;
  permissions: EmployeePermission[];
  walletBalance: number;
  language: Language;
  active: boolean;
  createdAt: string;
}

export interface Plan {
  id: string;
  code: 'STARTER' | 'BUSINESS' | 'PRO';
  name: string;
  monthlyPriceDa: number;
  annualPriceDa: number;
  maxPrinters: number;
  maxStations: number;
  maxEmployees: number;
  features: string[];
  active: boolean;
}

export interface PricingRule {
  id: string;
  merchantId: string;
  serviceType: ServiceType;
  paperFormat: PaperFormat;
  colorMode: ColorMode;
  sidesMode: SidesMode;
  unitPriceDa: number;
  effectiveFrom: string;
  active: boolean;
  updatedAt: string;
}

export interface Shop {
  id: string;
  slug: string;
  code: string;
  name: string;
  ownerId: string;
  ownerName: string;
  wilaya: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  lat: number;
  lng: number;
  hours: string;
  isOpenNow: boolean;
  autoPrint: boolean;
  services: ServiceType[];
  planCode: 'STARTER' | 'BUSINESS' | 'PRO';
  subscriptionStatus: 'active' | 'expiring' | 'suspended';
  subscriptionEndsAt: string;
  status: 'active' | 'pending' | 'suspended';
  creditStockDa: number;
  commissionTotalDa: number;
  creditsSoldDa: number;
  bridgeOnlineCount: number;
  printerOnlineCount: number;
  scannerOnlineCount: number;
  accentColor: string;
  createdAt: string;
  pricingRules?: PricingRule[];
}

export interface OrderFile {
  id: string;
  orderId?: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  fileType: 'pdf' | 'docx' | 'xlsx' | 'jpg' | 'png';
  createdAt: string;
}

export interface OrderEvent {
  id: string;
  orderId: string;
  status: string;
  note: string;
  actorId: string | null;
  actorName: string;
  createdAt: string;
}

export interface Order {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  serviceType: ServiceType;
  templateType?: string | null;
  paperFormat: PaperFormat;
  colorMode: ColorMode;
  sidesMode: SidesMode;
  orientation: OrientationMode;
  pageSelection: 'all' | 'selected' | 'custom';
  customPages: string;
  selectedPageCount: number;
  copies: number;
  fitMode: FitMode;
  unitPriceDa: number;
  totalPriceDa: number;
  paymentMethod: 'wallet' | 'counter';
  status: OrderStatus;
  refusalReason: string | null;
  errorMessage: string | null;
  stationId: string | null;
  printerId: string | null;
  scanDownloadToken: string | null;
  files: OrderFile[];
  events: OrderEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  reference: string;
  merchantId: string | null;
  merchantName?: string;
  userId: string | null;
  userName?: string;
  type:
    | 'client_topup'
    | 'order_payment'
    | 'order_refund'
    | 'stock_procurement'
    | 'stock_debit_sale'
    | 'commission_earned'
    | 'manual_adjustment';
  amountDa: number;
  direction: 'credit' | 'debit';
  balanceAfterDa: number;
  relatedRef: string | null;
  note: string;
  createdAt: string;
}

export interface ProcurementRequest {
  id: string;
  reference: string;
  merchantId: string;
  merchantName: string;
  amountDa: number;
  paymentMethod: 'ccp' | 'baridimob' | 'bank_transfer' | 'cash';
  paymentReference: string;
  proofNote: string;
  comment: string;
  status: ProcurementStatus;
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BridgeStation {
  id: string;
  merchantId: string;
  merchantName?: string;
  name: string;
  hostname: string;
  osPlatform: string;
  daemonVersion: string;
  tokenPrefix: string;
  status: 'online' | 'offline' | 'revoked';
  lastHeartbeatAt: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface BridgeDevice {
  id: string;
  merchantId: string;
  stationId: string;
  stationName?: string;
  deviceType: 'printer' | 'scanner';
  name: string;
  model: string;
  connectionType: 'usb' | 'ipp' | 'tcp_9100' | 'escl' | 'sane' | 'wsd';
  connectionUri: string;
  formats: PaperFormat[];
  supportsColor: boolean;
  supportsDuplex: boolean;
  maxResolutionDpi: number;
  isDefault: boolean;
  enabled: boolean;
  status: 'online' | 'busy' | 'offline' | 'error';
  lastError: string | null;
  tonerPercent: number | null;
  paperLevel: string | null;
  updatedAt: string;
}

export interface BridgeTask {
  id: string;
  orderId: string;
  orderReference: string;
  merchantId: string;
  stationId: string | null;
  deviceId: string | null;
  taskType: 'print' | 'scan' | 'photocopy';
  status: 'pending' | 'leased' | 'printing' | 'scanning' | 'completed' | 'failed';
  leaseToken: string | null;
  leaseExpiresAt: string | null;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  payloadJson: string;
  resultUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string | null;
  merchantId: string | null;
  roleScope: Role | 'all';
  severity: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  merchantId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}
