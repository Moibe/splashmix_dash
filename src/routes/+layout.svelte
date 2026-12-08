<script>
	import '@fortawesome/fontawesome-free/css/all.min.css';
	import '$lib/i18n';

	let { children } = $props();
</script>

{@render children()}

<style>
	/* En árabe cada texto se acomoda de derecha a izquierda según lo que diga; la distribución de la
	   página (cabecera, columnas, botones) se queda como está. */
	:global(html.idioma-rtl body *) {
		unicode-bidi: plaintext;
	}

	/* El texto de ejemplo de un campo vacío no sigue esa regla: se le dice aparte. */
	:global(html.idioma-rtl textarea:placeholder-shown),
	:global(html.idioma-rtl input:placeholder-shown) {
		direction: rtl;
	}
</style>
