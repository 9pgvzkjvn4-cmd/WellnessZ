package com.medassettracker.config;

import com.medassettracker.db.TenantContextDataSource;
import com.zaxxer.hikari.HikariDataSource;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

import javax.sql.DataSource;

/**
 * Runtime connections use the low-privilege {@code mat_app} login through {@link TenantContextDataSource}.
 * Flyway builds its own connection as {@code mat_owner} from {@code spring.flyway.user/password}.
 */
@Configuration
@EnableConfigurationProperties(MatProperties.class)
public class DataSourceConfig {

    @Bean
    @ConfigurationProperties("spring.datasource.hikari")
    HikariDataSource matPool(DataSourceProperties properties) {
        HikariDataSource pool = properties.initializeDataSourceBuilder().type(HikariDataSource.class).build();
        pool.setPoolName("mat-app");
        return pool;
    }

    @Bean
    @Primary
    DataSource dataSource(HikariDataSource matPool) {
        return new TenantContextDataSource(matPool);
    }
}
