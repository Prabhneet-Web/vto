# A new shop: what you send, what we do, and when

## In order

| | Who | What | How long |
|---|---|---|---|
| 1 | You | Send: your website addresses (every one that will show the try-on, test sites too, for example `https://your-shop.myshopify.com`), your name and brand colour, and the products with their photos ([how to photograph them](upload-guide.md); for makeup, a spreadsheet with each shade's colour is enough) | |
| 2 | You | If you want your own start screen: its words, in each language, and the address of your privacy page ([integration.md](integration.md)) | |
| 3 | We | Build each product from its photo and look at it on a face. Those a photo can't build come back on a list | glasses: the same day for a good photo. Lenses, lashes and makeup: minutes |
| 4 | We | Test and release, then send you your client id and a link to your try-on | about an hour |
| 5 | You | Look at every product on your own face, from the link, and tell us which don't look right | |
| 6 | You | Add the script, the buttons and the cart: Shopify and WooCommerce below, any other shop or an app in [integration.md](integration.md). It works on your own computer (`http://localhost`) from the first day, with your id or with ours for testing | |
| 7 | You | Add the paragraph on the camera to your privacy policy, and our address to your security headers if you send any ([integration.md](integration.md)) | |
| 8 | Both | Try it in the shop on a real iPhone and a real Android phone, in each of your languages: open, try on, add to cart, close | |

Later products: send them the same way (steps 1, 3, 4). Your buttons for them appear by themselves.

**Compare.** Shoppers can see 2, or up to 4, pairs of glasses, coloured lenses, lash styles or shades of makeup on themselves at once. It is included, and nothing changes on your side. Tell us if you would rather not have it.

The pieces below work on a product page and offer that product's own colours or shades. In both, put your try-on address in place of `https://vto.example.com` and your id in place of `your-id`. A product's **SKU** in the shop must be the one you sent us (capital or small letters make no difference). A link that opens the try-on by itself (an ad, a QR code): the product's page with `?tryon=<its SKU>`.

## Shopify

In the theme editor, open a product page's template, add a **Custom Liquid** block under the buy buttons, and paste this. (A theme without that block: the same lines in its product template's code.)

```liquid
<style>[data-vto-sku][hidden] { display: none !important }</style>
<button type="button" class="button button--secondary button--full-width" hidden
  data-vto-sku="{{ product.selected_or_first_available_variant.sku | escape }}"
  data-vto-only="{% for v in product.variants %}{{ v.sku | escape }} {% endfor %}">Try on</button>
<script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async></script>
<script>
  (() => {
    const button = document.currentScript.parentElement.querySelector('[data-vto-sku]');
    // Each SKU, in small letters (the try-on gives it as it is on our list), and its id.
    const ids = { {% for v in product.variants %}{{ v.sku | downcase | json }}: {{ v.id }}{% unless forloop.last %}, {% endunless %}{% endfor %} };
    // Opens on the colour picked on the page: the one its form would put in the cart.
    button.addEventListener('click', () => {
      const id = document.querySelector('form[action*="/cart/add"] [name="id"]')?.value;
      button.dataset.vtoSku = Object.keys(ids).find((sku) => ids[sku] == id) ?? button.dataset.vtoSku;
    });
    addEventListener('vto:addtocart', async (e) => {
      const added = await fetch(`${Shopify.routes.root}cart/add.js`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ id: ids[e.detail.sku.toLowerCase()], quantity: 1 }] }),
      });
      if (!added.ok) return alert((await added.json()).description); // sold out, for example
      await VTO.close();
      location.href = `${Shopify.routes.root}cart`;
    });
  })();
</script>
```

- Look at it in your shop's preview. Inside the theme editor the try-on stays blank: it opens only on your own addresses.
- To show your cart drawer instead of the cart page, replace the last line with your theme's own way to open it.
- For glasses, `e.detail.lens` is the lens colour the shopper chose. If you sell a choice, send it along: `properties: { Lens: e.detail.lens }` beside `quantity`.
- A product with more than 250 variants gives its first 250.

Checked on 26 Dec 2026 against Shopify's [cart/add.js](https://shopify.dev/docs/api/ajax/reference/cart), [variant](https://shopify.dev/docs/api/liquid/objects/variant) and [products with many variants](https://shopify.dev/docs/storefronts/themes/product-merchandising/variants/support-high-variant-products) pages, and tried with a Liquid engine on a page made like a theme's. Not yet tried in a real Shopify shop.

## WooCommerce

In your child theme's `functions.php`, or as a snippet in a snippets plugin:

```php
add_action( 'woocommerce_after_add_to_cart_button', function () {
  global $product;
  $ids = array(); // each SKU of this product, in small letters (the try-on gives it as it is on our list), and its id
  foreach ( $product->is_type( 'variable' ) ? $product->get_children() : array( $product->get_id() ) as $id ) {
    $ids[ strtolower( wc_get_product( $id )->get_sku() ) ] = $id;
  }
  unset( $ids[''] );
  if ( ! $ids ) return;
  ?>
  <style>[data-vto-sku][hidden] { display: none !important }</style>
  <button type="button" class="button" data-vto-sku="<?php echo esc_attr( array_key_first( $ids ) ); ?>" data-vto-only="<?php echo esc_attr( implode( ' ', array_keys( $ids ) ) ); ?>" hidden>Try on</button>
  <script src="https://vto.example.com/v1/sdk.js" data-client="your-id" async></script>
  <script>
  (() => {
    const button = document.querySelector( '[data-vto-sku]' );
    const ids = <?php echo wp_json_encode( $ids, JSON_HEX_TAG | JSON_FORCE_OBJECT ); ?>;
    // Opens on the colour picked on the page: its form holds that variation's id.
    button.addEventListener( 'click', () => {
      const id = button.form?.elements.variation_id?.value;
      button.dataset.vtoSku = Object.keys( ids ).find( ( sku ) => ids[ sku ] == id ) ?? button.dataset.vtoSku;
    } );
    const here = new URL( location );
    here.searchParams.delete( 'add-to-cart' ); // (added already: a reload must not add it again)
    history.replaceState( history.state, '', here );
    addEventListener( 'vto:addtocart', async ( e ) => {
      await VTO.close();
      const to = new URL( location ); // (now: the script has taken a link's ?tryon off it)
      to.searchParams.set( 'add-to-cart', ids[ e.detail.sku.toLowerCase() ] ); // WooCommerce adds it, and says so on the page
      location = to;
    } );
  })();
  </script>
  <?php
} );
```

- It uses WooCommerce's own add-to-cart address (`?add-to-cart=<id>`), so stock, notices and "Redirect to the cart page" work as for any product.
- For glasses, `e.detail.lens` is the lens colour the shopper chose.

Tried on 26 Dec 2026 on WordPress with the WooCommerce of that day, in the themes Twenty Twenty-Five and Storefront, with a simple product, a product with variations and one that has no try-on. Checked against WooCommerce's pages on [its cart](https://developer.woocommerce.com/docs/apis/store-api/resources-endpoints/cart/) and [what it does with `add-to-cart`](https://woocommerce.github.io/code-reference/files/woocommerce-includes-class-wc-form-handler.html). A theme with a product page of its own may leave out the place the button goes (`woocommerce_after_add_to_cart_button`): then ask us.
