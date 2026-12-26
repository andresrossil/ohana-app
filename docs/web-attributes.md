# Atributos comerciales para OHANA WEB

Consultar `web_catalog_attributes_v1(p_company uuid)` junto con `web_catalog_v1` durante la generación del catálogo. Ambos usan el mismo identificador de empresa. La primera consulta devuelve tres listas:

- `groups` contiene `id`, `name` y `display_order`.
- `attributes` contiene `id`, `group_id`, `name`, `display_order`, `icon`, `show_on_product` y `use_as_filter`.
- `products` contiene `product_id` y `attribute_ids`. Vincular con el catálogo por ID, no por slug ni por nombre.

Para la cinta, ordenar por grupo y atributo y mostrar únicamente los atributos con `show_on_product`. Omitir la cinta vacía. Para los filtros, agrupar los atributos con `use_as_filter` y omitir grupos vacíos. Combinar la categoría con los IDs seleccionados. El ERP conserva las asociaciones aunque se desactive un grupo o atributo. La consulta pública omite asociaciones inactivas y productos ausentes del catálogo publicado.

`icon` es un nombre de Lucide o un PNG en formato `data:image/png;base64,…`. Renderizar el PNG con una imagen, con texto visible junto al icono. Para entradas personalizadas, ERP valida y rasteriza los SVG y PNG antes de guardar.

Actualizar la respuesta en cada regeneración del catálogo para reflejar nombres, iconos y estados vigentes. Esta integración no requiere acceso a tablas administrativas ni cambia categorías, SEO o descripciones.
