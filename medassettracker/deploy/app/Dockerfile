# MedAssetTracker application image: Tomcat 10.1 on Java 21 (Eclipse Temurin)
ARG TOMCAT_IMAGE=tomcat:10.1-jdk21-temurin
FROM ${TOMCAT_IMAGE}
ARG WAR=app/medassettracker.war
ENV CATALINA_OPTS="-XX:+UseG1GC -XX:MaxRAMPercentage=75" \
    TZ=UTC
RUN rm -rf /usr/local/tomcat/webapps/* \
 && mkdir -p /var/lib/medassettracker/documents \
 && groupadd -r mat && useradd -r -g mat -d /usr/local/tomcat mat \
 && chown -R mat:mat /usr/local/tomcat /var/lib/medassettracker
# The WAR file name sets the context path: http://host:8080/medassettracker
COPY --chown=mat:mat ${WAR} /usr/local/tomcat/webapps/medassettracker.war
USER mat
EXPOSE 8080
CMD ["catalina.sh", "run"]
