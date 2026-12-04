@echo off
rem %CATALINA_BASE%\bin\setenv.bat - MedAssetTracker on Windows Server (Tomcat 10.1 run from the console / startup.bat).
rem When Tomcat runs as a Windows service, set the same variables with:  tomcat10w.exe //ES//Tomcat10  (Java tab)
rem or as system environment variables for the service account. Restrict this file's ACL to administrators.
set "SPRING_PROFILES_ACTIVE=preprod"
set "MAT_DB_URL=jdbc:postgresql://db.example.internal:5432/medassettracker?sslmode=verify-full"
set "MAT_DB_APP_PASSWORD=change-me"
set "MAT_FLYWAY_ENABLED=false"
set "MAT_STORAGE_FS_ROOT=D:\MedAssetTracker\documents"
set "MAT_SMTP_HOST=smtp.example.internal"
set "MAT_SMTP_PORT=587"
set "MAT_MAIL_ENABLED=true"
set "MAT_MAIL_FROM=medassettracker@example.org"
set "MAT_BASE_URL=https://medassettracker.example.org/medassettracker"
set "CATALINA_OPTS=%CATALINA_OPTS% -Xms1g -Xmx2g -XX:+UseG1GC -Duser.timezone=UTC -Dfile.encoding=UTF-8"
