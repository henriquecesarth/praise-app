import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../app/theme/app_theme.dart';
import '../../../app/providers.dart';
import '../data/auth_repository.dart';

enum AuthMode { login, signup }

/// Polished, accessible native authentication screen supporting both
/// Firebase native login and backend-provisioned registration.
///
/// Layout from docs/design/mockups/Login.dc.html: brand on top and the form on
/// a sheet below; side by side on wide screens.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  /// Width from which brand and form sit side by side.
  static const twoColumnWidth = 700.0;

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();

  AuthMode _mode = AuthMode.login;
  bool _obscurePassword = true;
  bool _obscureConfirmPassword = true;

  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  String? _errorMessage;

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  void _switchMode(AuthMode mode) {
    if (_mode == mode) return;
    setState(() {
      _mode = mode;
      _errorMessage = null;
      _formKey.currentState?.reset();
    });
  }

  Future<void> _submit() async {
    setState(() => _errorMessage = null);

    if (!_formKey.currentState!.validate()) {
      return;
    }

    final authNotifier = ref.read(authNotifierProvider.notifier);

    try {
      if (_mode == AuthMode.login) {
        await authNotifier.login(
          email: _emailController.text,
          password: _passwordController.text,
        );
      } else {
        await authNotifier.signup(
          name: _nameController.text,
          email: _emailController.text,
          password: _passwordController.text,
        );
      }
    } catch (_) {
      final authState = ref.read(authNotifierProvider);
      if (mounted && authState.hasError) {
        setState(() {
          _errorMessage =
              authState.failure?.message ??
              'Falha na autenticação. Verifique os dados.';
        });
      }
    }
  }

  Future<void> _forgotPassword() async {
    setState(() => _errorMessage = null);
    final email = _emailController.text.trim();
    if (!email.contains('@') || !email.contains('.')) {
      setState(
        () => _errorMessage = 'Informe seu e-mail para receber o link.',
      );
      return;
    }

    final repository = ref.read(authRepositoryProvider);
    if (repository is! PasswordResetSender) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      await (repository as PasswordResetSender).sendPasswordReset(email);
      messenger.showSnackBar(
        const SnackBar(
          content: Text(
            'Se houver uma conta com este e-mail, enviaremos o link para criar uma nova senha.',
          ),
        ),
      );
    } catch (_) {
      if (mounted) {
        setState(
          () => _errorMessage =
              'Não foi possível enviar o e-mail agora. Tente novamente.',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final brand = isDark ? AppColors.darkBrand : AppColors.green;
    final isLoading = ref.watch(authNotifierProvider).isAuthenticating;
    // Light status icons over the brand; navigation bar in the form color.
    final overlay = isDark
        ? AppTheme.darkSystemOverlayStyle.copyWith(
            systemNavigationBarColor: AppColors.darkBackground,
            systemNavigationBarDividerColor: AppColors.darkBackground,
          )
        : AppTheme.lightAppBarOverlayStyle;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: overlay,
      child: Scaffold(
        backgroundColor: brand,
        body: LayoutBuilder(
          builder: (context, constraints) {
            if (constraints.maxWidth >= LoginScreen.twoColumnWidth) {
              return Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Expanded(
                    child: SafeArea(
                      right: false,
                      // Scrolls: a phone on its side leaves little height.
                      child: Center(
                        child: SingleChildScrollView(
                          child: _BrandBlock(wide: true),
                        ),
                      ),
                    ),
                  ),
                  Expanded(
                    child: _sheet(
                      theme,
                      isLoading,
                      radius: const BorderRadius.horizontal(
                        left: Radius.circular(AppShape.sheet),
                      ),
                      scrollable: true,
                    ),
                  ),
                ],
              );
            }
            return CustomScrollView(
              slivers: [
                SliverFillRemaining(
                  hasScrollBody: false,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Expanded(
                        child: SafeArea(
                          bottom: false,
                          child: Align(
                            alignment: Alignment.bottomLeft,
                            child: _BrandBlock(wide: false),
                          ),
                        ),
                      ),
                      _sheet(
                        theme,
                        isLoading,
                        radius: const BorderRadius.vertical(
                          top: Radius.circular(AppShape.sheet),
                        ),
                        scrollable: false,
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _sheet(
    ThemeData theme,
    bool isLoading, {
    required BorderRadius radius,
    required bool scrollable,
  }) {
    final form = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: _form(theme, isLoading),
    );
    const padding = EdgeInsets.fromLTRB(
      AppShape.mobileGutter,
      28,
      AppShape.mobileGutter,
      28,
    );
    return Material(
      color: theme.scaffoldBackgroundColor,
      borderRadius: radius,
      child: SafeArea(
        top: scrollable,
        left: !scrollable,
        child: scrollable
            ? Center(
                child: SingleChildScrollView(padding: padding, child: form),
              )
            : Padding(
                padding: padding,
                child: Center(heightFactor: 1, child: form),
              ),
      ),
    );
  }

  InputDecoration _decoration(ThemeData theme, {Widget? suffixIcon}) {
    OutlineInputBorder border(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(AppShape.control),
          borderSide: BorderSide(color: color, width: width),
        );
    return InputDecoration(
      filled: true,
      fillColor: theme.colorScheme.surfaceContainer,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      suffixIcon: suffixIcon,
      enabledBorder: border(Colors.transparent),
      disabledBorder: border(Colors.transparent),
      focusedBorder: border(theme.colorScheme.secondary, 2),
      errorBorder: border(theme.colorScheme.error),
      focusedErrorBorder: border(theme.colorScheme.error, 2),
    );
  }

  Widget _visibilityToggle(bool obscured, VoidCallback onPressed) => IconButton(
    tooltip: obscured ? 'Mostrar senha' : 'Ocultar senha',
    icon: Icon(obscured ? Icons.visibility_off : Icons.visibility),
    onPressed: onPressed,
  );

  Widget _form(ThemeData theme, bool isLoading) {
    final isLogin = _mode == AuthMode.login;
    return Form(
      key: _formKey,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!isLogin) ...[
            Text('Criar nova conta', style: theme.textTheme.titleLarge),
            const SizedBox(height: 14),
          ],

          // Error Banner
          if (_errorMessage != null) ...[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: theme.colorScheme.errorContainer,
                borderRadius: BorderRadius.circular(AppShape.control),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.error_outline,
                    color: theme.colorScheme.onErrorContainer,
                    size: 20,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      _errorMessage!,
                      style: TextStyle(
                        color: theme.colorScheme.onErrorContainer,
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Name Field (Signup only)
          if (!isLogin) ...[
            _LabeledField(
              label: 'Nome completo',
              child: TextFormField(
                controller: _nameController,
                enabled: !isLoading,
                textInputAction: TextInputAction.next,
                autofillHints: const [AutofillHints.name],
                decoration: _decoration(theme),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Informe seu nome';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(height: 14),
          ],

          // Email Field
          _LabeledField(
            label: 'E-mail',
            child: TextFormField(
              key: const ValueKey('login_email'),
              controller: _emailController,
              enabled: !isLoading,
              keyboardType: TextInputType.emailAddress,
              textInputAction: TextInputAction.next,
              autofillHints: const [AutofillHints.email],
              decoration: _decoration(theme),
              validator: (value) {
                if (value == null || value.trim().isEmpty) {
                  return 'Informe seu e-mail';
                }
                if (!value.contains('@') || !value.contains('.')) {
                  return 'Informe um e-mail válido';
                }
                return null;
              },
            ),
          ),
          const SizedBox(height: 14),

          // Password Field
          _LabeledField(
            label: 'Senha',
            child: TextFormField(
              key: const ValueKey('login_password'),
              controller: _passwordController,
              enabled: !isLoading,
              obscureText: _obscurePassword,
              textInputAction: isLogin
                  ? TextInputAction.done
                  : TextInputAction.next,
              autofillHints: const [AutofillHints.password],
              onFieldSubmitted: (_) {
                if (_mode == AuthMode.login) _submit();
              },
              decoration: _decoration(
                theme,
                suffixIcon: _visibilityToggle(
                  _obscurePassword,
                  () => setState(() => _obscurePassword = !_obscurePassword),
                ),
              ),
              validator: (value) {
                if (value == null || value.isEmpty) {
                  return 'Informe sua senha';
                }
                if (_mode == AuthMode.signup && value.length < 6) {
                  return 'A senha deve ter pelo menos 6 caracteres';
                }
                return null;
              },
            ),
          ),
          const SizedBox(height: 14),

          if (isLogin)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: isLoading ? null : _forgotPassword,
                style: TextButton.styleFrom(
                  foregroundColor: theme.colorScheme.secondary,
                  minimumSize: const Size(
                    AppShape.minTouchTarget,
                    AppShape.minTouchTarget,
                  ),
                ),
                child: const Text('Esqueci a senha'),
              ),
            ),

          // Confirm Password Field (Signup only)
          if (!isLogin) ...[
            _LabeledField(
              label: 'Confirmar senha',
              child: TextFormField(
                controller: _confirmPasswordController,
                enabled: !isLoading,
                obscureText: _obscureConfirmPassword,
                textInputAction: TextInputAction.done,
                onFieldSubmitted: (_) => _submit(),
                decoration: _decoration(
                  theme,
                  suffixIcon: _visibilityToggle(
                    _obscureConfirmPassword,
                    () => setState(
                      () => _obscureConfirmPassword = !_obscureConfirmPassword,
                    ),
                  ),
                ),
                validator: (value) {
                  if (value == null || value.isEmpty) {
                    return 'Confirme sua senha';
                  }
                  if (value != _passwordController.text) {
                    return 'As senhas não coincidem';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(height: 14),
          ],

          const SizedBox(height: 4),

          // Submit Button
          ElevatedButton(
            onPressed: isLoading ? null : _submit,
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(AppShape.primaryButtonHeight),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(AppShape.control),
              ),
            ),
            child: isLoading
                ? const SizedBox(
                    height: 20,
                    width: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : Text(
                    isLogin ? 'Entrar' : 'Cadastrar',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
          ),
          const SizedBox(height: 6),

          // Mode switch (Login / Signup)
          Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                isLogin ? 'Novo por aqui?' : 'Já tenho conta',
                style: TextStyle(
                  fontSize: 13,
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              TextButton(
                onPressed: isLoading
                    ? null
                    : () => _switchMode(
                        isLogin ? AuthMode.signup : AuthMode.login,
                      ),
                style: TextButton.styleFrom(
                  foregroundColor: theme.colorScheme.secondary,
                  minimumSize: const Size(
                    AppShape.minTouchTarget,
                    AppShape.minTouchTarget,
                  ),
                ),
                child: Text(
                  isLogin ? 'Criar conta' : 'Entrar na conta',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BrandBlock extends StatelessWidget {
  final bool wide;

  const _BrandBlock({required this.wide});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(32, wide ? 32 : 48, 32, 32),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'LouvAIO',
            style: TextStyle(
              fontFamily: AppFonts.display,
              fontSize: 22,
              color: AppColors.accentOnBrand,
            ),
          ),
          const SizedBox(height: 12),
          Semantics(
            header: true,
            child: Text(
              'Seu ministério, em harmonia.',
              style: TextStyle(
                fontFamily: AppFonts.display,
                fontSize: wide ? 44 : 38,
                height: 1.1,
                color: AppColors.cream,
              ),
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            'Escalas, repertório, cifras e ensaio num só lugar.',
            style: TextStyle(
              fontSize: 15,
              height: 1.5,
              color: AppColors.onBrandSecondary,
            ),
          ),
        ],
      ),
    );
  }
}

/// Visible label above the field; screen readers hear it from the field itself,
/// so buttons inside the field stay separately focusable.
class _LabeledField extends StatelessWidget {
  final String label;
  final Widget child;

  const _LabeledField({required this.label, required this.child});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(
          child: Text(
            label,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500),
          ),
        ),
        const SizedBox(height: 6),
        Semantics(label: label, child: child),
      ],
    );
  }
}
