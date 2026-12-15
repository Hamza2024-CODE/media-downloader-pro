FROM serversideup/php:8.4-fpm-alpine

USER root

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

RUN echo "upload_max_filesize=2048M" > /usr/local/etc/php/conf.d/uploads.ini \
    && echo "post_max_size=2048M" >> /usr/local/etc/php/conf.d/uploads.ini \
    && echo "memory_limit=512M" >> /usr/local/etc/php/conf.d/uploads.ini \
    && echo "max_execution_time=600" >> /usr/local/etc/php/conf.d/uploads.ini

WORKDIR /var/www/backend
