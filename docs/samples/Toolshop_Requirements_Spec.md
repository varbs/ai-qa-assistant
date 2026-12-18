# Toolshop Web Store – Requirements Specification

**Application:** Practice Software Testing – Toolshop (https://practicesoftwaretesting.com/)
**Document type:** Sample requirements for QA analysis
**Version:** 1.0 · Draft

> This is a sample document written for practice. It describes the Toolshop demo store as observed on its public pages. Some statements are left deliberately vague or incomplete, so the Requirement Analyzer has gaps and questions to find.

## 1. Purpose and scope

The Toolshop is an online store that sells hand tools, power tools and other workshop products. This document covers:

- Browsing, searching, sorting and filtering products
- Product details, favourites and comparison
- Shopping cart and checkout
- Customer registration, sign in and password reset
- Contact form
- Language selection

Out of scope: the admin area, rentals, reporting and the public API.

## 2. User roles

| Role | Description |
| --- | --- |
| Guest | A visitor who is not signed in. Can browse, search and add products to the cart. |
| Customer | A registered user who is signed in. Can check out, save favourites and see their orders. |

## 3. Product catalogue

### 3.1 Product list (home page)

- FR-1: The home page shall show products in a grid, 9 products per page, with pagination controls.
- FR-2: Each product card shall show the product image, name, price in USD and a CO₂ rating from A to E.
- FR-3: A product that is out of stock shall show the label "Out of stock".
- FR-4: The user can sort products by Name (A–Z, Z–A), Price (High–Low, Low–High) and CO₂ Rating (A–E, E–A).
- FR-5: The user can filter by price range using a slider from 0 to 200. The default range is 1 to 100.
- FR-6: The user can filter by category (Hand Tools, Power Tools, Other and their subcategories), by brand, and by "Show only eco-friendly products".
- FR-7: Filters, sorting and search can be combined. The results should update quickly.

### 3.2 Search

- FR-8: The user can search products by name using the search box. Clicking **Search** shows the matching products. Clicking **X** clears the search.
- FR-9: When no products match, the page shall show a message that no products were found.

### 3.3 Product details

- FR-10: Selecting a product opens its detail page, showing name, price, CO₂ rating, description and a Specifications table (for example handle material, length, material, warranty and weight).
- FR-11: The user can change the quantity with the − and + buttons or by typing a number. The quantity must be at least 1.
- FR-12: **Add to cart** adds the chosen quantity to the cart and shows a confirmation message. The cart icon in the header shows the total number of items.
- FR-13: **Add to favourites** saves the product to the customer's favourites. A guest who selects it shall be asked to sign in.
- FR-14: **Compare** adds the product to a comparison list. The maximum number of products that can be compared is to be decided.
- FR-15: An out-of-stock product cannot be added to the cart.

## 4. Shopping cart and checkout

### 4.1 Cart

- FR-16: The cart shows each product with its quantity, unit price and line total, and the cart total.
- FR-17: The user can change quantities and remove products. Totals update immediately.

### 4.2 Checkout

Checkout has four steps: **Cart → Sign in → Billing address → Payment**.

- FR-18: A guest must sign in or register before entering a billing address. A customer who is already signed in skips the sign-in step.
- FR-19: The billing address step asks for street, city, state, country and postal code. All fields are required.
- FR-20: The payment step offers these methods: Bank Transfer, Cash on Delivery, Credit Card, Buy Now Pay Later and Gift Card. Each method shows its own fields (for example card number, expiry date, CVV and card holder name for Credit Card).
- FR-21: After a successful payment, the user sees a confirmation message with an invoice number, and the cart is emptied.
- FR-22: Payment should be secure.

## 5. Accounts

### 5.1 Registration

- FR-23: A guest can register with: first name, last name, date of birth (YYYY-MM-DD), country, postal code, house number, street, city, state, phone, email address and password. All fields are required.
- FR-24: Choosing a country and entering a postal code and house number may fill in the street and city automatically.
- FR-25: The email address must be unique. If it is already registered, an error is shown.
- FR-26: The customer must be at least 18 years old.
- FR-27: The password must be strong.
- FR-28: After registering, the user is taken to the sign-in page.

### 5.2 Sign in

- FR-29: A customer signs in with email address and password.
- FR-30: Wrong credentials show the message "Invalid email or password".
- FR-31: After 3 failed attempts, the account is locked.
- FR-32: After signing in, the customer is taken to **My account**, and the header shows their name instead of "Sign in".

### 5.3 Forgot password

- FR-33: The **Forgot your Password?** link lets the customer request a password reset by entering their email address.

## 6. Contact form

- FR-34: The contact form asks for first name, last name, email address, subject, message and an optional attachment.
- FR-35: Subject options are: Customer service, Webmaster, Return and Payment.
- FR-36: The message must be at least 50 characters long.
- FR-37: Only .txt attachments are accepted, and the file must be empty (0 KB).
- FR-38: After sending, the form is replaced with the message "Thanks for your message! We will contact you shortly."
- FR-39: A signed-in customer's name and email address are filled in automatically.

## 7. Language

- FR-40: The user can switch the interface language from the header. Supported languages: DE, EL, EN, ES, FR, NL and TR.
- FR-41: The chosen language should be remembered.

## 8. Non-functional requirements

- NFR-1: Pages should load fast.
- NFR-2: The store shall work on the latest versions of Chrome, Firefox, Safari and Edge, on desktop and mobile.
- NFR-3: The site should be accessible.
- NFR-4: Passwords shall never be shown in plain text or stored unencrypted.

## 9. Acceptance criteria

**AC-1 (Add to cart)**
Given a guest is on the detail page of an in-stock product
When they set the quantity to 3 and select Add to cart
Then a confirmation message is shown and the cart icon shows 3.

**AC-2 (Sign in failure)**
Given a registered customer
When they sign in with the right email address and a wrong password
Then the message "Invalid email or password" is shown and they stay on the sign-in page.

**AC-3 (Contact form message length)**
Given a user filling in the contact form
When the message has fewer than 50 characters and they select Send
Then an error says the message must be at least 50 characters and the form is not sent.

**AC-4 (Checkout as guest)**
Given a guest with products in the cart
When they proceed to checkout
Then they are asked to sign in before they can enter a billing address.

## 10. Open questions

- What happens to the cart when a guest signs in? Is it merged with a cart saved earlier?
- How long does an account stay locked after 3 failed sign-in attempts, and how is it unlocked?
- Is tax or shipping added to the cart total?
