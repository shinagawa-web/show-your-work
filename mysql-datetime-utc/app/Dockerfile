FROM ruby:3.4.13-slim-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential git pkg-config default-libmysqlclient-dev libyaml-dev tzdata curl \
 && rm -rf /var/lib/apt/lists/*
ENV BUNDLE_JOBS=4
RUN gem install rails -v 8.1.4.1 --no-document
WORKDIR /
RUN rails _8.1.4.1_ new shop --database=mysql
WORKDIR /shop
RUN sed -i 's/^gem "rails", .*/gem "rails", "8.1.4.1"/' Gemfile && bundle install
RUN bin/rails generate scaffold Order name:string
RUN sed -i '/^    # config.time_zone = /a\    config.time_zone = "Tokyo"' config/application.rb \
 && grep -q '^    config.time_zone = "Tokyo"$' config/application.rb
