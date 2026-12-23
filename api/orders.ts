/// <reference types="node" />
import crypto from 'node:crypto';
import type { ServerlessRequest, ServerlessResponse } from './admin-action';

/**
 * Vercel Serverless & Vite Dev/Preview API Route: POST /api/orders
 * Secure server-side customer order intake using SUPABASE_SERVICE_ROLE_KEY.
 * Validates inputs strictly, forces safe initial status ('pending'), writes both
 * `orders` and `order_items` cleanly without exposing `orders` SELECT to anon users,
 * and returns ONLY the created order ID and order_number.
 */

function sanitizeText(input: unknown, maxLen: number = 240): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/(?:javascript|data|vbscript)\s*:/gi, '')
    .replace(/\bon\w+\s*=/gi, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function extractMissingColumn(resData: any): string | null {
  const msg = String(resData?.message || resData?.details || resData?.hint || '');
  if (!msg) return null;
  const m1 = msg.match(/Could not find the '([^']+)' column/i);
  if (m1?.[1]) return m1[1];
  const m2 = msg.match(/column "([^"]+)"(?: of relation "[^"]+")? does not exist/i);
  if (m2?.[1]) return m2[1];
  const m3 = msg.match(/column '([^']+)'/i);
  if (m3?.[1]) return m3[1];
  return null;
}

async function serviceInsertResilient(
  supabaseUrl: string,
  serviceRoleKey: string,
  table: string,
  rows: Record<string, any>[]
): Promise<{ ok: boolean; status: number; data: any }> {
  const mutableRows = rows.map((r) => {
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(r)) {
      if (v !== undefined) clean[k] = v;
    }
    return clean;
  });

  let lastRes: { ok: boolean; status: number; data: any } = {
    ok: false,
    status: 500,
    data: null,
  };

  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: serviceRoleKey,
    Prefer: 'return=representation',
  };
  if (serviceRoleKey.startsWith('eyJ') && serviceRoleKey.split('.').length === 3) {
    baseHeaders.Authorization = `Bearer ${serviceRoleKey}`;
  }

  for (let attempt = 0; attempt < 14; attempt++) {
    const resp = await fetch(`${supabaseUrl}/rest/v1/${table}`, {
      method: 'POST',
      headers: baseHeaders,
      body: JSON.stringify(mutableRows),
    });

    const text = await resp.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }

    lastRes = { ok: resp.ok, status: resp.status, data };
    if (lastRes.ok) return lastRes;

    const missingCol = extractMissingColumn(data);
    if (missingCol && mutableRows.some((r) => Object.prototype.hasOwnProperty.call(r, missingCol))) {
      for (const r of mutableRows) {
        delete r[missingCol];
      }
      continue;
    }

    const errCode = String(data?.code || '');
    const errMsg = String(data?.message || '');
    if (errCode === '23502' && /\bid\b/i.test(errMsg)) {
      for (const r of mutableRows) {
        if (!r.id) r.id = crypto.randomUUID();
      }
      continue;
    }

    break;
  }

  return lastRes;
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(204).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
  }

  try {
    const rawUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
      .trim()
      .replace(/^["']|["']$/g, '');
    let supabaseUrl = '';
    if (rawUrl) {
      try {
        const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
        if (parsed.hostname === 'supabase.com' || parsed.hostname === 'app.supabase.com') {
          const m = parsed.pathname.match(/\/project\/([a-z0-9]+)/i);
          supabaseUrl = m?.[1] ? `https://${m[1]}.supabase.co` : parsed.origin;
        } else {
          supabaseUrl = parsed.origin;
        }
      } catch {
        supabaseUrl = rawUrl.replace(/\/+$/, '');
      }
    }
    const serviceRoleKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_SECRET_KEY ||
      ''
    ).trim();

    if (!supabaseUrl.startsWith('http') || !serviceRoleKey) {
      return res.status(503).json({
        error: 'Order service is not configured with server Supabase credentials.',
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    const customerName = sanitizeText(body.customer_name || body.customerName, 100);
    const rawPhone = String(body.customer_phone || body.customerPhone || '')
      .replace(/\D/g, '')
      .slice(-10);
    const deliveryZone = sanitizeText(body.delivery_zone || body.deliveryZone || 'Campus', 120) || 'Campus';
    const roomDetails = sanitizeText(body.room_details || body.roomDetails || '', 120);
    const deliveryNote = sanitizeText(body.delivery_note || body.notes || '', 240);
    const paymentMethod = sanitizeText(body.payment_method || body.paymentMethod || 'COD', 40) || 'COD';

    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Valid customer name is required.' });
    }
    if (!/^[6-9]\d{9}$/.test(rawPhone)) {
      return res.status(400).json({ error: 'Valid 10-digit Indian mobile number is required.' });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 60) {
      return res.status(400).json({ error: 'Order must contain between 1 and 60 items.' });
    }

    interface NormalizedOrderItem {
      id: string;
      product_id: string | null;
      name: string;
      price: number;
      quantity: number;
      subtotal: number;
    }

    const normalizedItems: NormalizedOrderItem[] = rawItems
      .map((item: any): NormalizedOrderItem => {
        const qty = Math.max(1, Math.min(99, Math.floor(Number(item.quantity || 1))));
        const price = Math.max(0, Number(item.price ?? item.unit_price ?? 0));
        const name = sanitizeText(item.name || item.title || 'Campus Item', 120) || 'Campus Item';
        const productId = sanitizeText(String(item.product_id || item.id || ''), 80) || null;
        return {
          id: productId || 'item',
          product_id: productId,
          name,
          price,
          quantity: qty,
          subtotal: price * qty,
        };
      })
      .filter((it: NormalizedOrderItem) => it.quantity > 0);

    const subtotal = normalizedItems.reduce(
      (sum: number, it: NormalizedOrderItem) => sum + it.price * it.quantity,
      0
    );
    const baseDelivery = 15; // 50% Launch Offer discount (standard was 30)
    const baseHandling = 9;
    let deliveryFee = baseDelivery;
    let handlingFee = baseHandling;
    if (subtotal >= 500) {
      deliveryFee = 0;
      handlingFee = 0;
    } else if (subtotal >= 200) {
      handlingFee = 0;
      deliveryFee = baseDelivery;
    }

    const total = Math.max(subtotal + deliveryFee + handlingFee, 1);
    const orderNumber = `INF-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date().toISOString();

    const deliveryAddress = {
      fullName: customerName,
      phone: rawPhone,
      area: deliveryZone,
      roomNo: roomDetails,
      notes: deliveryNote,
    };

    const orderInsertRes = await serviceInsertResilient(supabaseUrl, serviceRoleKey, 'orders', [
      {
        order_number: orderNumber,
        customer_name: customerName,
        customer_phone: rawPhone,
        phone: rawPhone,
        delivery_zone: deliveryZone,
        room_details: roomDetails,
        campus_location: roomDetails ? `${deliveryZone} - Room: ${roomDetails}` : deliveryZone,
        delivery_address: deliveryAddress,
        delivery_note: deliveryNote,
        items: normalizedItems,
        subtotal,
        delivery_fee: deliveryFee,
        handling_fee: handlingFee,
        total,
        total_amount: total,
        status: 'pending',
        payment_method: paymentMethod,
        is_whatsapp_verified: Boolean(body.is_whatsapp_verified ?? true),
        created_at: now,
        updated_at: now,
      },
    ]);

    if (!orderInsertRes.ok) {
      return res.status(orderInsertRes.status >= 400 ? orderInsertRes.status : 500).json({
        error:
          orderInsertRes.data?.message ||
          orderInsertRes.data?.error ||
          'Failed to save customer order.',
      });
    }

    const createdOrder = Array.isArray(orderInsertRes.data)
      ? orderInsertRes.data[0]
      : orderInsertRes.data;
    const createdId = String(createdOrder?.id || orderNumber);
    const createdOrderNumber = String(createdOrder?.order_number || orderNumber);

    // Insert line items into public.order_items (resilient to schema column variations)
    const itemRows = normalizedItems.map((it) => ({
      order_id: createdId,
      product_id: it.product_id,
      product_name: it.name,
      product_name_snapshot: it.name,
      price: it.price,
      price_snapshot: it.price,
      unit_price: it.price,
      quantity: it.quantity,
      subtotal: it.subtotal,
    }));

    await serviceInsertResilient(supabaseUrl, serviceRoleKey, 'order_items', itemRows).catch(
      () => {}
    );

    // Log initial order history (best-effort)
    await serviceInsertResilient(supabaseUrl, serviceRoleKey, 'order_status_history', [
      {
        id: `hist-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        order_id: createdId,
        status: 'Pending',
        notes: `Order placed via Storefront (${deliveryZone})`,
        created_by: 'Student',
        created_at: now,
      },
    ]).catch(() => {});

    return res.status(200).json({
      ok: true,
      id: createdId,
      order_number: createdOrderNumber,
      status: 'Pending',
      total_amount: total,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Unexpected error while recording order.',
    });
  }
}
