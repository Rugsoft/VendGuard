# ESPECIFICACIÓN TÉCNICA · INTEGRACIÓN ASISTENTE CHATBOT (n8n)
**Proyecto:** Gestor de Incidencias de Vending (*VendGuard*)  
**Documento:** `specs/technical/chat_assistant_contracts.md`  
**Protocolo:** JWT (RFC 7519) · HS256 · Webhook n8n  
**Metodología:** SDD (Specification-Driven Development) · Contratos Técnicos  

---

## 1. Propósito y Alcance

Permitir la asistencia contextual e interactiva a personal interno (Coordinadores y Técnicos de Ruta) mediante el widget conversacional de **n8n**, asegurando que:
1. El chatbot solo esté visible y operativo para usuarios autenticados.
2. Cada mensaje transmita la identidad criptográficamente verificada del usuario (`sub`, `name`, `role`) a través de los metadatos del widget.
3. Se conserve intacto el sistema de sesión existente de VendGuard (`auth_token_...`), evitando regresiones en la API y el MVP.

---

## 2. Contrato de Criptografía y Token JWT

### 2.1 Especificación del Token (`chat_token`)
El backend emitirá un JSON Web Token (JWT) conforme al estándar **RFC 7519**, firmado con algoritmo simétrico **HMAC-SHA256 (HS256)**.

* **Secreto de firma:** La misma clave resuelta por `SecretProvider::authSecret()` (`SECRET_KEY` en producción, fallback dev en local).
* **Estructura (3 partes en base64url separadas por puntos):**
  `header.payload.signature`

#### Header:
```json
{
  "alg": "HS256",
  "typ": "JWT"
}
```

#### Payload (Claims requeridos por el flujo de n8n):
```json
{
  "sub": "12",
  "name": "Carlos García",
  "email": "carlos@vendguard.com",
  "role": "coordinador",
  "iat": 1730712000,
  "exp": 1730740800
}
```
* `sub`: Identificador único del usuario (cadena numérica o entera correspondiente a `User::getId()`).
* `name`: Nombre completo del usuario (`User::getName()`).
* `email`: Correo del usuario (`User::getEmail()`).
* `role`: Rol del usuario en minúsculas (`coordinador` o `tecnico`), derivado de `UserRole`.
* `iat`: Timestamp Unix de emisión.
* `exp`: Timestamp Unix de expiración (vigencia estándar de 8 horas = 28.800 segundos).

---

## 3. Contratos de la API REST

### 3.1 Respuesta de Login Interno (`POST /api/auth/login`)
Se extiende el payload de respuesta exitosa (`200 OK`) añadiendo el campo `chat_token`. Los campos `token` y `user` permanecen 100% inalterados.

```json
{
  "success": true,
  "data": {
    "token": "auth_token_eyJhbGciOi...",
    "chat_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMiIsIm5hbWUiOiJDYXJsb3MgR2FyY8OtYSIsInJvbGUiOiJjb29yZGluYWRvciIsImV4cCI6MTczMDc0MDgwMH0.signature...",
    "user": {
      "id": 12,
      "name": "Carlos García",
      "email": "carlos@vendguard.com",
      "role": "COORDINATOR",
      "phone": "+34600112233"
    }
  },
  "message": "Sesión iniciada correctamente"
}
```

---

## 4. Integración en el Frontend (Vue 3 SPA)

### 4.1 Gestión de Estado (`public/assets/js/store.js`)
* Se agrega `chatToken` al estado global reactivo (`state.chatToken`).
* Al ejecutar `setInternalSession(user, token, chatToken)`:
  * Se almacena `chatToken` en el estado y en `localStorage` (dentro de `vendguard_internal_session`).
* Al ejecutar `logout()`:
  * Se limpia `chatToken` del estado y del almacenamiento local.
  * Se dispara la destrucción o limpieza del widget de n8n del DOM.

### 4.2 Carga y Montaje del Widget (`public/assets/js/utils/n8nChat.js`)
* **Configuración opt-in / *fail-closed* (H-3, enmienda `H-50-QA-01`, 2026-12-24):** la hoja de estilos y el bundle residen en `public/assets/js/config/chatAssistant.js` (`CHAT_ASSISTANT_DEFAULTS`), que **no** fija ninguna URL de webhook de tenant en el repositorio y nace desactivado por defecto (`enabled: false`, `webhookUrl: ''`). Para activarlo, el despliegue debe declarar `window.VENDGUARD_CHAT_CONFIG` antes de cargar `app.js` con `enabled: true` **y** una `webhookUrl` `https://` válida. Solo se aceptan URLs absolutas `https://` y números positivos; si falta `webhookUrl` o no es `https://`, la configuración degrada de forma segura (*fail-closed*) a `enabled: false` y `webhookUrl: ''`. Ningún otro módulo del cliente fija estas URLs.
* **Silencio cuando está desactivado (`H-50-QA-01`):** si `!config.enabled || !config.webhookUrl`, `mountChatWidget()` desmonta cualquier resto y retorna de inmediato sin emitir peticiones de red, errores `404` ni avisos en consola.
* **Condición de renderizado:** Solo se instancia si el asistente está habilitado (`enabled: true` con `webhookUrl` `https://` válida), `state.user` está activo, existe `state.chatToken` vigente y el rol del usuario pertenece a `CHAT_ALLOWED_ROLES` (Coordinación y Técnico de Ruta).
* **Arranque libre de CDN:** el montaje se programa en el primer hueco de inactividad (`requestIdleCallback`, con `setTimeout(mountDelayMs)` de respaldo) y la importación del bundle se resuelve con techo de espera (`loadTimeoutMs`, 8 s por defecto). Un CDN lento o caído no retrasa el arranque: en el peor caso el asistente no aparece y se avisa por `console.warn`. Cerrar sesión cancela un montaje pendiente y retira la hoja inyectada.
* **Configuración del cliente n8n:**
  ```javascript
  createChat({
    webhookUrl: config.webhookUrl,
    metadata: {
      token: state.chatToken
    },
    // H-40-UI-06: la sonda previa ya validó la sesión; no repetirla al cargar.
    loadPreviousSession: false
  });
  ```
* **Disponibilidad previa al montaje (H-40-UI-06):** antes de inyectar el lanzador se envía una sonda `POST` al webhook con `action=loadPreviousSession`, un identificador efímero y los mismos metadatos del usuario. Solo un estado 2xx con CORS válido permite continuar. Un fallo de red, CORS, HTTP o tiempo de espera deja el asistente sin montar y registra un `console.warn`; no queda una burbuja interactiva inoperante. `createChat` también retira sus nodos si lanza una excepción.
* **Comportamiento en Logout:** Al cerrar sesión, el elemento contenedor `#n8n-chat` o los nodos inyectados por el script se remueven del DOM para evitar sesiones huérfanas.

---

## 5. Criterios de Aceptación y Validación (Fase 2 Gate)

| ID | Criterio | Verificación |
| :--- | :--- | :--- |
| **CA-01** | `AuthService::generateChatToken(User $user)` emite un JWT válido con 3 segmentos separados por punto **para Coordinación y Técnico de Ruta**; cualquier otro rol recibe `null`. | Test unitario verificando estructura `base64(header).base64(payload).base64(hmac)` y alcance por rol en `ChatTokenServiceTest.php` (§5). |
| **CA-02** | Los claims `sub`, `name`, `role`, `exp` se corresponden fielmente con la entidad `User`. | Test unitario de decodificación y aserción de claims. |
| **CA-03** | `POST /api/auth/login` devuelve tanto `token` tradicional como `chat_token`. | Test de integración en `AuthControllerTest.php`. |
| **CA-04** | El secreto HMAC empleado por el backend coincide con `SecretProvider::authSecret()`. | Test criptográfico de verificación cruzada con `hash_hmac`. |
| **CA-05** | El frontend monta el widget únicamente ante login interno exitoso **cuyo rol esté en `CHAT_ALLOWED_ROLES`** y lo remueve en logout o si la sesión pasa a un rol sin derecho. | Verificación de ciclo de vida en `store.js` / interfaz web y `N8nChatScopeTest.mjs` (guarda de rol y de puntero). |
| **CA-06** | Los destinos externos del asistente se resuelven por configuración y ningún módulo del cliente fija URLs de webhook; por defecto nace en modo *opt-in* / *fail-closed* (`enabled: false`, `webhookUrl: ''`) sin peticiones ni ruido en consola, y cuando se activa con `enabled: true` + `webhookUrl` `https://` el montaje es diferido y con techo de espera. | `N8nChatScopeTest.mjs` §3–§4 (defaults apagados, silencio sin webhook, validación *fail-closed*, activación explícita, ausencia de literales en `n8nChat.js`, techo de espera y cancelación del montaje pendiente al cerrar sesión). |
| **CA-07** | Si el webhook no responde, CORS lo bloquea o devuelve un estado no satisfactorio, el lanzador no se monta; una inicialización fallida no deja controles interactivos rotos. | `N8nChatScopeTest.mjs` §6 (sonda 2xx, fallo de red/CORS, error HTTP, tiempo de espera y ausencia de carga de sesión duplicada). |
