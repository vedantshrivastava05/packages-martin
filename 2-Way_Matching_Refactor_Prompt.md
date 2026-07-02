# Task: Refactor the Existing 2-Way Matching Workflow

## Objective

Refactor the existing 2-way matching implementation to support
**multiple invoices against a single Purchase Order (PO)** while
maintaining accurate tracking of the remaining PO quantity and amount.

The existing implementation assumes that only a single invoice can be
matched against a PO. The new implementation must allow multiple
invoices to reference the same PO until its quantities and monetary
value are exhausted.

Do **not** rewrite the entire module. Modify the existing implementation
while preserving the current architecture, APIs, database design (where
possible), and coding style.

------------------------------------------------------------------------

# Existing Workflow

Current workflow:

1.  Invoice is uploaded.
2.  OCR extracts invoice data.
3.  Invoice is matched against a Purchase Order.
4.  Only one invoice can be linked to a Purchase Order.
5.  If matched, the invoice status becomes **Matched**.
6.  The invoice is sent for approval.
7.  Once approved, processing ends.

------------------------------------------------------------------------

# New Workflow

``` text
Invoice Uploaded
        ↓
OCR Extraction
        ↓
Status = Pending Match
        ↓
Fetch Purchase Order
        ↓
Perform 2-Way Matching
        ↓
      Match?
   ┌──────────────┐
   │              │
 No               Yes
 │                │
 ▼                ▼
Wait for      Status = Matched
manual review     ↓
or rejection   Update Remaining
                PO Quantity &
                Remaining Amount
                    ↓
            Status = Pending Approval
                    ↓
              Approver Decision
              ┌───────────────┐
              │               │
          Approved        Rejected
              │               │
              ▼               ▼
      Keep PO Changes   Revert PO Changes
              │               │
              ▼               ▼
      Status = Approved  Status = Pending Review
```

------------------------------------------------------------------------

# Purchase Order Structure

## PO Level

-   PO Number
-   Supplier Name
-   Currency
-   Total Amount

## PO Item Level

Each item should contain:

-   Item Name / Description
-   Ordered Quantity
-   Remaining Quantity
-   Unit Price
-   Remaining Amount

If these fields do not already exist, modify the schema accordingly.

------------------------------------------------------------------------

# Matching Logic

## Step 1 - Fetch Purchase Order

Using the OCR-extracted PO Number:

-   Retrieve the corresponding Purchase Order.
-   If no Purchase Order exists:
    -   Do not perform matching.
    -   Leave the invoice for manual review/rejection by the AP Clerk or
        Finance Department.

## Step 2 - Validate Header Information

Before validating line items, verify:

-   Supplier Name matches the PO.
-   Currency matches the PO.

If either validation fails:

-   Matching fails.
-   Do not modify the Purchase Order.

## Step 3 - Validate Line Items

Perform matching **line item by line item**.

For every invoice item:

1.  Find the corresponding PO item.
2.  Validate:
    -   Invoice Quantity ≤ Remaining Quantity
    -   Invoice Unit Price = PO Unit Price

If **any** line item fails validation:

-   Matching fails.
-   Do not modify the Purchase Order.

Only if **every** line item passes should the invoice be matched.

------------------------------------------------------------------------

# Updating the Purchase Order

Once an invoice is successfully matched:

For every matched item:

-   Remaining Quantity = Remaining Quantity − Invoice Quantity
-   Remaining Amount = Remaining Amount − (Invoice Quantity × Unit
    Price)

Then:

-   Update invoice status to **Matched**.
-   Immediately move the invoice to **Pending Approval**.

The updated PO values should remain stored while awaiting approval.

------------------------------------------------------------------------

# Approval Workflow

## Approved

-   Keep all updated PO values.
-   Update invoice status to **Approved**.

## Rejected

Reverse every modification made during matching.

For every invoice line item:

-   Remaining Quantity = Remaining Quantity + Invoice Quantity
-   Remaining Amount = Remaining Amount + (Invoice Quantity × Unit
    Price)

Update invoice status to **Pending Review**.

The Purchase Order should be restored to the exact state it was in
before matching.

------------------------------------------------------------------------

# Multiple Invoice Support

The system must support multiple invoices referencing the same Purchase
Order.

A Purchase Order should remain available until all quantities or
monetary value have been consumed.

There should no longer be any restriction limiting a PO to a single
invoice.

------------------------------------------------------------------------

# Example

## Purchase Order (PO-1001)

  Item       Ordered Qty   Remaining Qty   Unit Price   Remaining Amount
  -------- ------------- --------------- ------------ ------------------
  Bolt               100             100          ₹10             ₹1,000
  Nut                 50              50           ₹5               ₹250
  Washer              80              80           ₹2               ₹160

## Invoice A

  Item       Invoice Qty   Unit Price
  -------- ------------- ------------
  Bolt                30          ₹10
  Nut                 20           ₹5
  Washer              10           ₹2

All validations pass.

PO after matching:

  Item       Remaining Qty   Remaining Amount
  -------- --------------- ------------------
  Bolt                  70               ₹700
  Nut                   30               ₹150
  Washer                70               ₹140

Invoice Status: - Matched - Pending Approval

## If Invoice A is Approved

PO remains unchanged.

Invoice Status: Approved

## If Invoice A is Rejected

Rollback the Purchase Order.

  Item       Remaining Qty   Remaining Amount
  -------- --------------- ------------------
  Bolt                 100             ₹1,000
  Nut                   50               ₹250
  Washer                80               ₹160

Invoice Status: Pending Review

## Invoice B

  Item     Invoice Qty   Unit Price
  ------ ------------- ------------
  Bolt              50          ₹10
  Nut               10           ₹5

Validation passes.

PO becomes:

  Item       Remaining Qty   Remaining Amount
  -------- --------------- ------------------
  Bolt                  20               ₹200
  Nut                   20               ₹100
  Washer                70               ₹140

## Invoice C

  Item     Invoice Qty   Unit Price
  ------ ------------- ------------
  Bolt              25          ₹10

Validation fails because only **20** Bolt units remain.

Result:

-   Matching fails.
-   PO remains unchanged.
-   Invoice waits for manual review.

------------------------------------------------------------------------

# Business Rules

-   One Purchase Order can have multiple invoices.
-   Every invoice references exactly one Purchase Order.
-   Matching must occur at the line-item level.
-   Validate:
    -   Supplier Name
    -   Currency
    -   Quantity
    -   Unit Price
-   Never modify the Purchase Order if matching fails.
-   Update the remaining quantity and remaining amount immediately after
    a successful match.
-   Revert all PO changes if the invoice is rejected.
-   Preserve all unrelated existing functionality.
-   Minimize refactoring and reuse existing services wherever possible.

------------------------------------------------------------------------

# Deliverables

1.  Backend matching logic.
2.  Purchase Order update logic.
3.  Purchase Order rollback logic.
4.  Database/schema changes (if required).
5.  Invoice status transitions.
6.  Support for multiple invoices against a single Purchase Order.
7.  Update repositories/services/APIs where required.
8.  Update or create unit tests covering:
    -   Successful match
    -   Quantity mismatch
    -   Price mismatch
    -   Supplier mismatch
    -   Currency mismatch
    -   Multiple invoices against a single PO
    -   Approval workflow
    -   Rejection rollback
    -   Remaining quantity reaching exactly zero
    -   Remaining amount reaching exactly zero

The implementation should be modular, maintainable, and consistent with
the existing project architecture.
