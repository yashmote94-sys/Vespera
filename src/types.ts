export type UserRole = 'super_admin' | 'bar_owner' | 'cashier' | 'waiter';
export type AuthPortal = 'owner' | 'staff' | 'admin';

export type OrderStatus = 'pending' | 'accepted' | 'preparing' | 'ready' | 'served' | 'cancelled';

export type SessionStatus = 'open' | 'awaiting_settlement' | 'paid' | 'closed';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  portal: AuthPortal;
  tenant_id: number | null;
  tenant_name: string | null;
  tenant_slug: string | null;
}

export interface SubscriptionPlan {
  id: number;
  code: string;
  name: string;
  tagline: string;
  monthly_price_inr: number;
  max_tables: number;
  max_staff: number;
  features: string[];
}

export interface TenantSubscription {
  id: number;
  tenant_id: number;
  plan_id: number;
  plan_code: string;
  plan_name: string;
  plan_tagline: string;
  monthly_price_inr: number;
  max_tables: number;
  max_staff: number;
  features: string[];
  status: 'active' | 'trialing' | 'past_due' | 'expired' | 'cancelled';
  current_period_start: string;
  current_period_end: string;
  auto_renew: boolean;
  is_entitled: boolean;
  days_remaining: number;
}

export interface PaymentReceivingProfile {
  scope: 'platform' | 'tenant';
  tenant_id: number | null;
  display_name: string;
  upi_id: string;
  bank_account_holder: string;
  bank_name: string;
  bank_account_number: string;
  bank_ifsc: string;
  payment_link_url: string;
  accept_cash: boolean;
  instructions: string;
  has_digital_method: boolean;
  updated_at?: string;
}

export interface SubscriptionInvoice {
  id: number;
  tenant_id?: number;
  tenant_name?: string;
  tenant_slug?: string;
  plan_code: string;
  plan_name: string;
  amount_inr: number;
  status: 'pending' | 'paid' | 'failed';
  billing_period_start: string;
  billing_period_end: string;
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  payer_reference?: string;
  payment_method?: string;
  paid_at: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: number;
  actor_email: string;
  actor_role: string;
  action: string;
  detail: string;
  created_at: string;
  tenant_name?: string | null;
}

export interface MenuCategory {
  id: number;
  name: string;
  sort_order: number;
}

export interface MenuItem {
  id: number;
  category_id: number;
  name: string;
  description: string;
  price: number;
  image_url: string | null;
  is_available: boolean;
  is_veg: boolean;
}

export interface PublicMenuResponse {
  tenant: {
    id: number;
    name: string;
    slug: string;
    cuisine_type: string;
  };
  table: {
    id: number;
    number: string;
    label: string;
    seats: number;
    qr_token: string;
  };
  categories: MenuCategory[];
  items: MenuItem[];
  active_session: {
    id: number;
    status: SessionStatus;
    opened_at: string;
    total_amount: number;
    payment_request_method: string | null;
    order_count: number;
  } | null;
}

export interface BillOrderItem {
  id: number;
  name: string;
  unit_price: number;
  quantity: number;
}

export interface BillOrder {
  id: number;
  status: OrderStatus;
  notes: string;
  created_at: string;
  total: number;
  items: BillOrderItem[];
}

export interface PaymentRecord {
  id: number;
  amount: number;
  method: 'cash' | 'online';
  status: 'pending' | 'success' | 'failed' | 'refunded';
  gateway_order_id: string | null;
  gateway_payment_id: string | null;
  payer_reference?: string;
  created_at: string;
}

export interface PublicBillResponse {
  tenant: {
    id: number;
    name: string;
    slug: string;
    cuisine_type: string;
  };
  table: {
    id: number;
    number: string;
    label: string;
    qr_token: string;
  };
  session: {
    id: number;
    status: SessionStatus;
    opened_at: string;
    closed_at: string | null;
    total_amount: number;
    payment_request_method: string | null;
  } | null;
  orders: BillOrder[];
  payments: PaymentRecord[];
  payment_profile: PaymentReceivingProfile;
  payment_mode: string;
}

export interface StaffOrder {
  id: number;
  session_id: number;
  status: OrderStatus;
  notes: string;
  created_at: string;
  total: number;
  table_number: string;
  table_label: string;
  session_status: SessionStatus;
  items: Array<{
    id: number;
    name: string;
    unit_price: number;
    qty: number;
  }>;
}

export interface CashierSession {
  id: number;
  status: SessionStatus;
  opened_at: string;
  closed_at: string | null;
  total_amount: number;
  payment_request_method: string | null;
  paid_method?: string | null;
  pending_reference?: string | null;
  table_number: string;
  table_label: string;
  orders: BillOrder[];
}

export interface OwnerStats {
  today_sales: number;
  open_tab_value: number;
  active_tables: number;
  total_tables: number;
  total_orders: number;
  pending_orders: number;
  top_items: Array<{
    name: string;
    qty_sold: number;
    revenue: number;
  }>;
  recent_orders: Array<{
    id: number;
    status: OrderStatus;
    total: number;
    created_at: string;
    table_number: string;
  }>;
}

export interface OwnerTable {
  id: number;
  number: string;
  label: string;
  seats: number;
  qr_token: string;
  is_active: boolean;
  active_status: SessionStatus | null;
  active_total: number | null;
}

export interface StaffMember {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface AdminBar {
  id: number;
  name: string;
  slug: string;
  cuisine_type: string;
  is_active: boolean;
  created_at: string;
  owner_email: string | null;
  table_count: number;
  active_sessions: number;
  total_orders: number;
  total_revenue: number;
  sample_qr_token: string | null;
  subscription: TenantSubscription | null;
}
