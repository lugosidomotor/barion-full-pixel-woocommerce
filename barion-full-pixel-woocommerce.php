<?php
/**
 * Plugin Name: Barion Full Pixel for WooCommerce
 * Plugin URI: https://github.com/lugosidomotor/barion-full-pixel-woocommerce
 * Description: Lightweight, zero-dependency Full Barion Pixel e-commerce event tracking for WooCommerce with strict GDPR consent gating (CookieYes & WP Consent API). Builds on top of the existing Barion Payment Gateway Base Pixel.
 * Version: 1.0.3
 * Author: Dömötör Lugosi
 * Author URI: https://github.com/lugosidomotor
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * WC requires at least: 7.0
 * WC tested up to: 11.3
 * License: GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: barion-full-pixel-woocommerce
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class BFPW_Full_Barion_Pixel {

	private const VERSION           = '1.0.3';
	private const SESSION_QUEUE_KEY = 'bfpw_barion_pixel_queue';
	private const JSON_FLAGS        = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;

	private static ?self $instance = null;
	private bool $thankyou_rendered = false;

	public static function instance(): self {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	private function __construct() {
		add_action( 'before_woocommerce_init', [ $this, 'declare_hpos_compatibility' ] );
		add_action( 'plugins_loaded', [ $this, 'init' ], 20 );
	}

	/**
	 * Declare compatibility with WooCommerce High-Performance Order Storage (HPOS).
	 */
	public function declare_hpos_compatibility(): void {
		if ( class_exists( '\Automattic\WooCommerce\Utilities\FeaturesUtil' ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
		}
	}

	/**
	 * Bootstrap hooks on the storefront and WooCommerce AJAX cart fragment requests.
	 */
	public function init(): void {
		if ( ! class_exists( 'WooCommerce' ) ) {
			return;
		}

		if ( is_admin() && ! wp_doing_ajax() ) {
			return;
		}

		add_action( 'woocommerce_add_to_cart', [ $this, 'on_add_to_cart' ], 20, 6 );
		add_action( 'woocommerce_remove_cart_item', [ $this, 'on_remove_cart_item' ], 20, 2 );
		add_filter( 'woocommerce_add_to_cart_fragments', [ $this, 'inject_cart_fragments' ], 20 );
		add_action( 'woocommerce_after_cart_table', [ $this, 'render_inline_cart_events' ], 20 );
		add_action( 'woocommerce_cart_is_empty', [ $this, 'render_inline_cart_events' ], 20 );
		add_action( 'wp_enqueue_scripts', [ $this, 'enqueue_assets' ], 30 );
		add_action( 'woocommerce_before_thankyou', [ $this, 'render_thankyou_data' ], 20, 1 );
		add_action( 'woocommerce_thankyou', [ $this, 'render_thankyou_data' ], 20, 1 );
	}

	/**
	 * Detect jQuery/browser XHR requests (such as classic WooCommerce cart.js AJAX GET/POST updates).
	 */
	private function is_xhr_request(): bool {
		return isset( $_SERVER['HTTP_X_REQUESTED_WITH'] )
			&& 'xmlhttprequest' === strtolower( sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_REQUESTED_WITH'] ) ) );
	}

	/**
	 * Check whether a Barion Pixel ID is configured in the Barion Payment Gateway plugin.
	 */
	private function has_barion_pixel_id(): bool {
		$settings = get_option( 'woocommerce_barion_settings', [] );
		$has_id   = is_array( $settings ) && ! empty( $settings['barion_pixel_id'] );

		/**
		 * Filter whether Full Barion Pixel tracking should be enabled.
		 * Useful if your Base Barion Pixel is injected outside the standard Barion gateway plugin.
		 *
		 * @param bool $has_id Whether a Barion Pixel ID was detected in WooCommerce Barion settings.
		 */
		return (bool) apply_filters( 'bfpw_is_enabled', $has_id );
	}

	/**
	 * Return the localized unit label for Barion content items.
	 */
	private function get_unit_label(): string {
		$default = str_starts_with( (string) get_locale(), 'hu' ) ? 'db' : 'pcs';

		/**
		 * Filter the default unit label sent in Barion content objects.
		 *
		 * @param string $default Default unit label ('db' for Hungarian locales, 'pcs' otherwise).
		 */
		$unit = (string) apply_filters( 'bfpw_unit_label', $default );
		return '' !== trim( $unit ) ? trim( $unit ) : 'pcs';
	}

	/**
	 * Encode data safely for embedding inside HTML <script> tags.
	 *
	 * @param mixed $value Value to encode.
	 */
	private function encode_json_for_script( $value ): string {
		$json = wp_json_encode( $value, self::JSON_FLAGS );
		return is_string( $json ) ? $json : '[]';
	}

	/**
	 * Generate a unique identifier for queued cart events to prevent replay duplicates.
	 */
	private function generate_event_id(): string {
		try {
			return bin2hex( random_bytes( 8 ) );
		} catch ( \Throwable $e ) {
			return wp_generate_uuid4();
		}
	}

	/**
	 * Queue an event in the WooCommerce visitor session.
	 *
	 * @param string               $event   Barion event name.
	 * @param array<string, mixed> $payload Validated event properties.
	 */
	private function queue_session_event( string $event, array $payload ): void {
		if ( ! function_exists( 'WC' ) || ! WC()->session ) {
			return;
		}

		$queue = WC()->session->get( self::SESSION_QUEUE_KEY, [] );
		if ( ! is_array( $queue ) ) {
			$queue = [];
		}

		$queue[] = [
			'eventId' => $this->generate_event_id(),
			'event'   => $event,
			'payload' => $payload,
		];

		if ( count( $queue ) > 20 ) {
			$queue = array_slice( $queue, -20 );
		}

		WC()->session->set( self::SESSION_QUEUE_KEY, $queue );
	}

	/**
	 * Drain queued events from the WooCommerce visitor session.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function drain_session_events(): array {
		if ( ! function_exists( 'WC' ) || ! WC()->session ) {
			return [];
		}

		$queue = WC()->session->get( self::SESSION_QUEUE_KEY, [] );
		if ( ! is_array( $queue ) || empty( $queue ) ) {
			return [];
		}

		WC()->session->set( self::SESSION_QUEUE_KEY, [] );
		return $queue;
	}

	/**
	 * Build a Barion bp.js-compliant content item object from a WC_Product.
	 *
	 * Allowed keys in live pixel.barion.com/bp.js differ slightly per event:
	 * - 'content_view' (contentView / customizeProduct): allows imageUrl, disallows totalItemPrice.
	 * - 'cart_action'  (addToCart / removeFromCart):     allows totalItemPrice, disallows imageUrl.
	 * - 'contents_item' (contents[] in checkout/purchase/search): allows both totalItemPrice and imageUrl.
	 *
	 * @param WC_Product $product             WooCommerce product or variation.
	 * @param float      $quantity            Item quantity.
	 * @param float|null $override_unit_price Optional gross unit price override.
	 * @param string     $context             One of 'contents_item', 'content_view', 'cart_action'.
	 * @return array<string, mixed>
	 */
	private function build_product_item( WC_Product $product, float $quantity = 1.0, ?float $override_unit_price = null, string $context = 'contents_item' ): array {
		$quantity = $quantity > 0 ? $quantity : 1.0;

		if ( null !== $override_unit_price ) {
			$unit_price = round( $override_unit_price, 2 );
		} else {
			$raw_price  = wc_get_price_including_tax( $product );
			$unit_price = is_numeric( $raw_price ) ? round( (float) $raw_price, 2 ) : 0.0;
		}

		$sku = trim( (string) $product->get_sku() );
		$id  = '' !== $sku ? $sku : (string) $product->get_id();

		$item = [
			'id'          => $id,
			'contentType' => 'Product',
			'name'        => wp_strip_all_tags( $product->get_name() ),
			'unit'        => $this->get_unit_label(),
			'unitPrice'   => $unit_price,
			'currency'    => get_woocommerce_currency(),
			'quantity'    => $quantity,
		];

		if ( 'content_view' !== $context ) {
			$item['totalItemPrice'] = round( $unit_price * $quantity, 2 );
		}

		$category = $this->get_product_category_path( $product );
		if ( '' !== $category ) {
			$item['category'] = $category;
		}

		if ( $product->is_type( 'variation' ) ) {
			$variant_text = wc_get_formatted_variation( $product, true, false, false );
			$variant_text = trim( wp_strip_all_tags( (string) $variant_text ) );
			if ( '' !== $variant_text ) {
				$item['variant'] = $variant_text;
			}
		}

		if ( 'cart_action' !== $context ) {
			$image_id = $product->get_image_id();
			if ( ! $image_id && $product->get_parent_id() ) {
				$parent = wc_get_product( $product->get_parent_id() );
				if ( $parent ) {
					$image_id = $parent->get_image_id();
				}
			}
			if ( $image_id ) {
				$image_url = wp_get_attachment_image_url( (int) $image_id, 'woocommerce_single' );
				if ( $image_url ) {
					$item['imageUrl'] = esc_url_raw( $image_url );
				}
			}
		}

		return $item;
	}

	/**
	 * Build a pipe-delimited category hierarchy (e.g. "Furniture|Sofas") per Barion docs.
	 */
	private function get_product_category_path( WC_Product $product ): string {
		$product_id = $product->get_parent_id() ? $product->get_parent_id() : $product->get_id();
		$terms      = get_the_terms( $product_id, 'product_cat' );

		if ( empty( $terms ) || is_wp_error( $terms ) ) {
			return '';
		}

		$best_chain = [];
		foreach ( $terms as $term ) {
			$ancestors = array_reverse( get_ancestors( $term->term_id, 'product_cat', 'taxonomy' ) );
			$chain     = [];
			foreach ( $ancestors as $ancestor_id ) {
				$ancestor = get_term( $ancestor_id, 'product_cat' );
				if ( $ancestor && ! is_wp_error( $ancestor ) ) {
					$chain[] = wp_strip_all_tags( $ancestor->name );
				}
			}
			$chain[] = wp_strip_all_tags( $term->name );

			if ( count( $chain ) > count( $best_chain ) ) {
				$best_chain = $chain;
			}
		}

		return implode( '|', $best_chain );
	}

	/**
	 * Build contents array and gross revenue from the current WooCommerce cart.
	 *
	 * @return array{contents: array<int, array<string, mixed>>, revenue: float}
	 */
	private function get_cart_payload_data(): array {
		$contents = [];

		if ( ! function_exists( 'WC' ) || ! WC()->cart ) {
			return [
				'contents' => [],
				'revenue'  => 0.0,
			];
		}

		foreach ( WC()->cart->get_cart() as $cart_item ) {
			if ( empty( $cart_item['data'] ) || ! ( $cart_item['data'] instanceof WC_Product ) ) {
				continue;
			}

			$product    = $cart_item['data'];
			$quantity   = isset( $cart_item['quantity'] ) ? (float) $cart_item['quantity'] : 1.0;
			$line_tot   = isset( $cart_item['line_total'] ) ? (float) $cart_item['line_total'] : 0.0;
			$line_tax   = isset( $cart_item['line_tax'] ) ? (float) $cart_item['line_tax'] : 0.0;
			$unit_price = $quantity > 0 ? ( ( $line_tot + $line_tax ) / $quantity ) : null;

			$contents[] = $this->build_product_item( $product, $quantity, $unit_price );
		}

		$revenue = (float) WC()->cart->get_total( 'edit' );
		if ( $revenue <= 0 && ! empty( $contents ) ) {
			foreach ( $contents as $c ) {
				$revenue += (float) $c['totalItemPrice'];
			}
		}

		return [
			'contents' => $contents,
			'revenue'  => round( $revenue, 2 ),
		];
	}

	/**
	 * Hook: WooCommerce add-to-cart mutation.
	 */
	public function on_add_to_cart( $cart_item_key, $product_id, $quantity, $variation_id, $variation, $cart_item_data ): void {
		if ( ! $this->has_barion_pixel_id() ) {
			return;
		}

		$target_id = ! empty( $variation_id ) ? (int) $variation_id : (int) $product_id;
		$product   = wc_get_product( $target_id );
		if ( ! $product ) {
			return;
		}

		$this->queue_session_event( 'addToCart', $this->build_product_item( $product, (float) $quantity, null, 'cart_action' ) );
	}

	/**
	 * Hook: WooCommerce cart item removal.
	 */
	public function on_remove_cart_item( $cart_item_key, $cart ): void {
		if ( ! $this->has_barion_pixel_id() || ! ( $cart instanceof WC_Cart ) ) {
			return;
		}

		$cart_item = $cart->get_cart_item( $cart_item_key );
		if ( empty( $cart_item ) || empty( $cart_item['data'] ) || ! ( $cart_item['data'] instanceof WC_Product ) ) {
			return;
		}

		$product  = $cart_item['data'];
		$quantity = isset( $cart_item['quantity'] ) ? (float) $cart_item['quantity'] : 1.0;

		$this->queue_session_event( 'removeFromCart', $this->build_product_item( $product, $quantity, null, 'cart_action' ) );
	}

	/**
	 * Deliver queued cart events through WooCommerce's native AJAX cart fragments.
	 * Avoids exposing any custom unauthenticated AJAX or REST endpoints.
	 *
	 * @param array<string, string> $fragments Existing cart fragments.
	 * @return array<string, string>
	 */
	public function inject_cart_fragments( array $fragments ): array {
		if ( ! $this->has_barion_pixel_id() ) {
			return $fragments;
		}

		$events = $this->drain_session_events();
		$json   = $this->encode_json_for_script( $events );

		$fragments['#bfpw-cart-events'] = '<script id="bfpw-cart-events" type="application/json">' . $json . '</script>';
		return $fragments;
	}

	/**
	 * Enqueue the frontend bridge script and pass page-scoped structured data.
	 */
	public function enqueue_assets(): void {
		if ( ! $this->has_barion_pixel_id() ) {
			return;
		}

		wp_enqueue_script(
			'bfpw-barion-full-pixel',
			plugin_dir_url( __FILE__ ) . 'assets/js/barion-full-pixel.js',
			[ 'jquery' ],
			self::VERSION,
			true
		);

		$data = $this->build_page_data();
		wp_add_inline_script(
			'bfpw-barion-full-pixel',
			'window.bfpwPixelData = ' . $this->encode_json_for_script( $data ) . ';',
			'before'
		);

		add_action( 'wp_footer', [ $this, 'render_fragment_placeholder' ], 5 );
	}

	public function render_fragment_placeholder(): void {
		echo '<script id="bfpw-cart-events" type="application/json">[]</script>' . "\n";
	}

	/**
	 * Output queued cart events inside the swapped cart DOM during classic cart.js XHR updates.
	 *
	 * WooCommerce's cart.js fetches the cart URL via XHR and only swaps `.woocommerce-cart-form`
	 * (or `.woocommerce` when emptied), discarding `<head>`/`<footer>` inline scripts. Rendering
	 * queued events inside `woocommerce_after_cart_table` / `woocommerce_cart_is_empty` preserves
	 * `removeFromCart` reliably even when the last item is removed under WP Rocket.
	 */
	public function render_inline_cart_events(): void {
		if ( ! $this->is_xhr_request() || ! $this->has_barion_pixel_id() ) {
			return;
		}

		$events = $this->drain_session_events();
		if ( empty( $events ) ) {
			return;
		}

		echo '<script class="bfpw-inline-cart-events" type="application/json">' . $this->encode_json_for_script( $events ) . '</script>' . "\n";
	}

	/**
	 * Output thank-you purchase payload strictly inside `woocommerce_thankyou`.
	 *
	 * WooCommerce only executes `woocommerce_thankyou` (inside checkout/thankyou.php)
	 * AFTER its own order-key, logged-in customer ownership, and guest email verification
	 * checks have all passed. No order data is exposed when WooCommerce requires login
	 * or email verification.
	 *
	 * @param int $order_id Order ID passed by WooCommerce.
	 */
	public function render_thankyou_data( $order_id ): void {
		if ( $this->thankyou_rendered || ! $this->has_barion_pixel_id() ) {
			return;
		}

		$order = absint( $order_id ) ? wc_get_order( absint( $order_id ) ) : false;
		if ( ! ( $order instanceof WC_Order ) ) {
			return;
		}

		$this->thankyou_rendered = true;

		// Skip stale orders revisited long after checkout (default: 24 hours).
		$max_age = (int) apply_filters( 'bfpw_purchase_max_age', DAY_IN_SECONDS );
		$created = $order->get_date_created();
		if ( $max_age > 0 && $created && ( time() - $created->getTimestamp() ) > $max_age ) {
			return;
		}

		$step = $this->resolve_purchase_step( $order );
		if ( null === $step ) {
			// Unpaid / pending payment (e.g. awaiting Barion payment): do not report as purchase.
			return;
		}

		$order_contents = [];
		foreach ( $order->get_items( 'line_item' ) as $item ) {
			if ( ! ( $item instanceof WC_Order_Item_Product ) ) {
				continue;
			}
			$qty        = (float) $item->get_quantity();
			$qty        = $qty > 0 ? $qty : 1.0;
			$line_gross = (float) $item->get_total() + (float) $item->get_total_tax();
			$unit_price = round( $line_gross / $qty, 2 );
			$prod       = $item->get_product();

			if ( $prod instanceof WC_Product ) {
				$order_contents[] = $this->build_product_item( $prod, $qty, $unit_price, 'contents_item' );
			} else {
				$order_contents[] = [
					'id'             => (string) $item->get_product_id(),
					'contentType'    => 'Product',
					'name'           => wp_strip_all_tags( $item->get_name() ),
					'unit'           => $this->get_unit_label(),
					'unitPrice'      => $unit_price,
					'totalItemPrice' => round( $line_gross, 2 ),
					'currency'       => $order->get_currency(),
					'quantity'       => $qty,
				];
			}
		}

		if ( empty( $order_contents ) ) {
			return;
		}

		$email_hash    = '';
		$billing_email = strtolower( trim( (string) $order->get_billing_email() ) );
		if ( '' !== $billing_email && is_email( $billing_email ) ) {
			$email_hash = sha1( $billing_email );
		}

		$thankyou_payload = [
			'eventId'      => 'purchase-' . $order->get_id() . '-' . $step,
			'event'        => 'purchase',
			'persistDedup' => true,
			'emailHash'    => $email_hash,
			'payload'      => [
				'contents'    => $order_contents,
				'currency'    => $order->get_currency(),
				'revenue'     => round( (float) $order->get_total(), 2 ),
				'orderNumber' => (string) $order->get_order_number(),
				'contentType' => 'Product',
				'step'        => $step,
			],
		];

		echo '<script id="bfpw-thankyou-data" type="application/json">' . $this->encode_json_for_script( $thankyou_payload ) . '</script>' . "\n";
	}

	/**
	 * Resolve the Barion Pixel `purchase` step for an order, or null if it should not fire yet.
	 *
	 * - Failed / cancelled -> -1 (per Barion Pixel FAQ for unsuccessful payments)
	 * - Pending / draft / trash -> null (not completed/paid)
	 * - Barion gateway orders -> 4 only when `$order->is_paid()`, null while still unpaid
	 * - Offline/other confirmed orders (`processing`, `completed`, `on-hold`) -> 4
	 */
	private function resolve_purchase_step( WC_Order $order ): ?int {
		if ( $order->has_status( [ 'failed', 'cancelled' ] ) ) {
			return -1;
		}

		if ( $order->has_status( [ 'pending', 'checkout-draft', 'auto-draft', 'trash' ] ) ) {
			return null;
		}

		if ( 'barion' === $order->get_payment_method() ) {
			return $order->is_paid() ? 4 : null;
		}

		if ( $order->is_paid() || $order->has_status( [ 'processing', 'completed', 'on-hold' ] ) ) {
			return 4;
		}

		return null;
	}

	/**
	 * Assemble structured Barion Full Pixel events and page context.
	 *
	 * @return array<string, mixed>
	 */
	private function build_page_data(): array {
		$currency = get_woocommerce_currency();
		$events   = [];

		// 1. Drain server-queued cart events only on uncacheable non-XHR pages
		// (prevents WP Rocket cache pollution and avoids draining into discarded cart.js XHR HTML).
		$is_post_request = isset( $_SERVER['REQUEST_METHOD'] ) && 'POST' === strtoupper( sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) );
		if ( ! $this->is_xhr_request() && ( is_cart() || is_checkout() || is_user_logged_in() || $is_post_request ) ) {
			foreach ( $this->drain_session_events() as $queued ) {
				$events[] = $queued;
			}
		}

		// 2. Single product page -> contentView (+ variation map for customizeProduct).
		$variations_map = [];
		if ( is_product() ) {
			$product = wc_get_product( get_the_ID() );
			if ( $product instanceof WC_Product ) {
				$events[] = [
					'event'   => 'contentView',
					'payload' => $this->build_product_item( $product, 1.0, null, 'content_view' ),
				];

				if ( $product->is_type( 'variable' ) && $product instanceof WC_Product_Variable ) {
					foreach ( $product->get_children() as $child_id ) {
						$variation = wc_get_product( $child_id );
						if ( $variation instanceof WC_Product ) {
							$variations_map[ (string) $child_id ] = $this->build_product_item( $variation, 1.0, null, 'content_view' );
						}
					}
				}
			}
		}

		// 3. Product category page -> categorySelection.
		if ( is_product_category() ) {
			$term = get_queried_object();
			if ( $term instanceof WP_Term ) {
				$ancestors = array_reverse( get_ancestors( $term->term_id, 'product_cat', 'taxonomy' ) );
				$names     = [];
				foreach ( $ancestors as $ancestor_id ) {
					$ancestor = get_term( $ancestor_id, 'product_cat' );
					if ( $ancestor && ! is_wp_error( $ancestor ) ) {
						$names[] = wp_strip_all_tags( $ancestor->name );
					}
				}
				$names[] = wp_strip_all_tags( $term->name );

				$events[] = [
					'event'   => 'categorySelection',
					'payload' => [
						'id'          => (string) $term->term_id,
						'name'        => wp_strip_all_tags( $term->name ),
						'category'    => implode( '|', $names ),
						'contentType' => 'Page',
					],
				];
			}
		}

		// 4. Search results page -> search.
		if ( is_search() ) {
			$query_str = trim( (string) get_search_query( false ) );
			if ( '' !== $query_str ) {
				global $wp_query;
				$contents = [];
				if ( $wp_query instanceof WP_Query && ! empty( $wp_query->posts ) ) {
					foreach ( $wp_query->posts as $post_obj ) {
						if ( 'product' === $post_obj->post_type ) {
							$prod = wc_get_product( $post_obj->ID );
							if ( $prod instanceof WC_Product ) {
								$contents[] = $this->build_product_item( $prod, 1.0 );
							}
						}
						if ( count( $contents ) >= 20 ) {
							break;
						}
					}
				}

				$search_payload = [
					'searchString' => $query_str,
					'contentType'  => 'Product',
					'currency'     => $currency,
					'totalResults' => $wp_query instanceof WP_Query ? (int) $wp_query->found_posts : count( $contents ),
				];
				if ( ! empty( $contents ) ) {
					$search_payload['contents'] = $contents;
				}

				$events[] = [
					'event'   => 'search',
					'payload' => $search_payload,
				];
			}
		}

		// 5. Checkout page (excluding thank-you) -> initiateCheckout + checkout context.
		$checkout_context = null;
		if ( is_checkout() && ! is_wc_endpoint_url( 'order-received' ) ) {
			$cart_data = $this->get_cart_payload_data();
			if ( ! empty( $cart_data['contents'] ) ) {
				$checkout_context = [
					'contents'    => $cart_data['contents'],
					'revenue'     => $cart_data['revenue'],
					'currency'    => $currency,
					'contentType' => 'Product',
				];

				$events[] = [
					'event'   => 'initiateCheckout',
					'payload' => array_merge( $checkout_context, [ 'step' => 1 ] ),
				];
			}
		}

		// 6. Logged-in user hashed email (only on non-cached logged-in requests).
		// Thank-you order data is intentionally NOT emitted here; it is rendered exclusively
		// inside `woocommerce_thankyou` after WooCommerce verifies login / guest email access.
		$email_hash = '';
		if ( is_user_logged_in() ) {
			$user = wp_get_current_user();
			if ( $user && ! empty( $user->user_email ) && is_email( $user->user_email ) ) {
				$email_hash = sha1( strtolower( trim( $user->user_email ) ) );
			}
		}

		/**
		 * Filter the CookieYes consent category required to activate Full Barion Pixel marketing events.
		 *
		 * @param string $category Default CookieYes category slug ('advertisement').
		 */
		$consent_category = sanitize_key( (string) apply_filters( 'bfpw_consent_category', 'advertisement' ) );
		if ( '' === $consent_category ) {
			$consent_category = 'advertisement';
		}

		return [
			'events'          => $events,
			'emailHash'       => $email_hash,
			'checkoutContext' => $checkout_context,
			'variationsMap'   => $variations_map,
			'isCheckout'      => is_checkout() && ! is_wc_endpoint_url( 'order-received' ),
			'consentCategory' => $consent_category,
		];
	}
}

BFPW_Full_Barion_Pixel::instance();
