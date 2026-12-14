import { config } from '../config/env.js';

/**
 * Fetch live catalogue from Optigo GET API
 */
export async function fetchOptigoProducts() {
  const url = config.optigo.apiUrl;
  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(`Optigo Products API Error: HTTP ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  if (!json.success || !Array.isArray(json.data)) {
    throw new Error(`Invalid response from Optigo Products API: ${json.message || 'No data array'}`);
  }

  return json.data;
}

/**
 * Generic POST dispatcher for the unified Optigo ShopifyApi endpoint.
 * Wraps payload array inside a JSON-escaped stringified ReqData key and attaches SpNo / SpVer headers.
 */
export async function postOptigoReqData(payloadArray) {
  const { postUrl, spNo, spVer, bearerToken } = config.optigo;

  const stringifiedReqData = JSON.stringify(payloadArray);
  const body = JSON.stringify({
    ReqData: stringifiedReqData
  });

  const headers = {
    'Content-Type': 'application/json',
    'SpNo': String(spNo || '9'),
    'SpVer': String(spVer || 'Live')
  };

  if (bearerToken) {
    headers['Authorization'] = `Bearer ${bearerToken.trim()}`;
  }

  const res = await fetch(postUrl, {
    method: 'POST',
    headers,
    body
  });

  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Optigo POST ${postUrl} returned non-JSON response (${res.status}): ${text}`);
  }
}

/**
 * Fetches existing customers from Optigo ERP (Evt: GetCustomer)
 */
export async function getOptigoCustomers() {
  const result = await postOptigoReqData([{ Evt: 'GetCustomer' }]);
  const customers = result?.Data?.customers || [];
  return {
    success: result?.Status === 200,
    totalRecords: result?.Data?.total_records ?? customers.length,
    customers,
    raw: result
  };
}

function buildCustomerPayload(evtName, { shopifyCustomerId, firstName, lastName, email, phone, address, company }) {
  const payloadObj = {
    Evt: evtName,
    Integration: [
      {
        source: 'SHOPIFY',
        external_id: String(shopifyCustomerId)
      }
    ],
    PersonalInfo: [
      {
        firstname: firstName || 'Valued',
        lastname: lastName || 'Customer',
        emailid: email || '',
        mobileno: phone || ''
      }
    ]
  };

  if (company?.companyname) {
    payloadObj.CompanyInfo = [
      {
        companyname: company.companyname,
        entitytype: company.entitytype || '',
        industrycategory: company.industrycategory || '',
        pannumber: company.pannumber || '',
        IECcode: company.IECcode || ''
      }
    ];
  }

  if (address) {
    payloadObj.CustomerAddress = [
      {
        Addresstype: 'SHIPPING',
        Addressline1: address.address1 || '',
        city: address.city || '',
        state: address.province || address.state || '',
        country: address.country || 'India',
        postalcode: address.zip || ''
      }
    ];
  }

  return [payloadObj];
}

/**
 * Creates or links a customer in Optigo ERP (Evt: CustomerCreate)
 */
export async function syncOptigoCustomer(customerData) {
  const payload = buildCustomerPayload('CustomerCreate', customerData);
  const result = await postOptigoReqData(payload);
  const dt = result?.Data?.DT?.[0];

  return {
    success: dt?.stat === 1,
    customerId: dt?.CustomerId || dt?.ExternalId || null,
    systemId: dt?.SystemId || null,
    message: dt?.stat_msg || result?.Message || 'Unknown response',
    raw: result
  };
}

/**
 * Updates an existing customer in Optigo ERP (Evt: CustomerUpdate)
 */
export async function updateOptigoCustomer(customerData) {
  const payload = buildCustomerPayload('CustomerUpdate', customerData);
  const result = await postOptigoReqData(payload);
  const dt = result?.Data?.DT?.[0];

  return {
    success: dt?.stat === 1,
    customerId: dt?.CustomerId || dt?.ExternalId || null,
    systemId: dt?.SystemId || null,
    message: dt?.stat_msg || result?.Message || 'Unknown response',
    raw: result
  };
}

/**
 * Dispatches a Shopify Order to Optigo ERP (Evt: CreateOrder)
 */
export async function createOptigoOrder(orderPayload) {
  const payload = [
    {
      Evt: 'CreateOrder',
      OrderDetails: [orderPayload]
    }
  ];

  const result = await postOptigoReqData(payload);
  const dt = result?.Data?.DT?.[0];

  return {
    success: dt?.stat === 1,
    optigoOrderNo: dt?.OptigoOrderNo || null,
    orderNumber: dt?.order_number || null,
    shopifyOrderId: dt?.shopify_order_id || dt?.ecom_order_id || null,
    message: dt?.stat_msg || result?.Message || 'Unknown response',
    raw: result
  };
}

/**
 * Cancels an order in Optigo ERP (Evt: cancelorder)
 */
export async function cancelOptigoOrder({ shopifyOrderId, orderNumber, cancelledAt, reason, remarks }) {
  const payload = [
    {
      Evt: 'cancelorder',
      OrderDetails: [
        {
          source: 'SHOPIFY',
          shopify_order_id: String(shopifyOrderId),
          order_number: String(orderNumber),
          cancelled_at: cancelledAt || new Date().toISOString(),
          cancel_reason: reason || 'CUSTOMER_REQUEST',
          remarks: remarks || 'Cancelled via Shopify Webhook'
        }
      ]
    }
  ];

  const result = await postOptigoReqData(payload);
  const dt = result?.Data?.DT?.[0];

  return {
    success: dt?.stat === 1,
    message: dt?.stat_msg || result?.Message || 'Unknown response',
    raw: result
  };
}
